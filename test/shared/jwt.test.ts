import * as jose from "jose";
import { B2BClient, Client } from "../../lib";
import { ClientError } from "../../lib/shared/errors";
import { verifyJwt } from "../../lib/shared/jwt";
import { authenticateM2MJwtLocal } from "../../lib/shared/sessions";
import {
  AKP_KID,
  Alg,
  claims,
  fixtures,
  JWKSServer,
  PROJECT_ID,
  RSA_KID,
  sign,
} from "../mldsa_helpers";

const ALGS: Alg[] = ["RS256", "ML-DSA-44"];

const jwtOptions = {
  audience: PROJECT_ID,
  issuer: [`stytch.com/${PROJECT_ID}`, "https://test.stytch.com"],
  typ: "JWT",
};

let server: JWKSServer;
let jwks: ReturnType<typeof jose.createRemoteJWKSet>;

beforeEach(async () => {
  server = new JWKSServer();
  await server.start();
  jwks = jose.createRemoteJWKSet(server.url);
});

afterEach(async () => {
  jest.restoreAllMocks();
  await server.stop();
});

// Moves the clock that jose uses for the JWKS cache.
function advanceClock(ms: number) {
  const later = Date.now() + ms;
  jest.spyOn(Date, "now").mockReturnValue(later);
}

describe("fixture tokens from an independent signer", () => {
  const { tokens } = fixtures;

  test.each([
    ["valid_mldsa", tokens.valid_mldsa],
    ["valid_rs256", tokens.valid_rs256],
  ])("accepts %s", async (_, { token }) => {
    const payload = await verifyJwt(token, jwks, jwtOptions);
    expect(payload.sub).toMatch(/^m2m-client-test/);
  });

  test.each([
    ["tampered_mldsa", tokens.tampered_mldsa, /signature verification failed/],
    ["expired_mldsa", tokens.expired_mldsa, /"exp" claim timestamp/],
    ["wrong_aud_mldsa", tokens.wrong_aud_mldsa, /unexpected "aud"/],
    ["wrong_iss_mldsa", tokens.wrong_iss_mldsa, /unexpected "iss"/],
    ["unknown_kid_mldsa", tokens.unknown_kid_mldsa, /no applicable key/],
    ["empty_pub_kid_mldsa", tokens.empty_pub_kid_mldsa, /no applicable key/],
    ["ML-DSA-44 with RSA kid", tokens.mldsa_alg_with_rsa_kid, /no applicable/],
    ["RS256 with AKP kid", tokens.rs256_alg_with_akp_kid, /no applicable key/],
  ])("rejects %s", async (_, { token }, message) => {
    await expect(verifyJwt(token, jwks, jwtOptions)).rejects.toThrow(message);
  });
});

describe.each(ALGS)("%s signature and header checks", (alg) => {
  test("rejects a tampered signature", async () => {
    const [header, payload, signature] = (await sign(alg, claims())).split(".");
    const bytes = jose.base64url.decode(signature);
    bytes[100] ^= 1;
    const token = `${header}.${payload}.${jose.base64url.encode(bytes)}`;
    await expect(verifyJwt(token, jwks, jwtOptions)).rejects.toThrow(
      /signature verification failed/
    );
  });

  test("rejects a truncated signature", async () => {
    const token = (await sign(alg, claims())).slice(0, -8);
    await expect(verifyJwt(token, jwks, jwtOptions)).rejects.toThrow(
      /signature verification failed/
    );
  });

  test("rejects a tampered payload", async () => {
    const [header, , signature] = (await sign(alg, claims())).split(".");
    const payload = jose.base64url.encode(
      JSON.stringify(claims({ sub: "someone-else" }))
    );
    await expect(
      verifyJwt(`${header}.${payload}.${signature}`, jwks, jwtOptions)
    ).rejects.toThrow(/signature verification failed/);
  });

  test("rejects a token with extra segments", async () => {
    const token = `${await sign(alg, claims())}.extra`;
    await expect(verifyJwt(token, jwks, jwtOptions)).rejects.toThrow(
      /Invalid Compact JWS/
    );
  });

  test("rejects the wrong typ", async () => {
    const token = await sign(alg, claims(), { typ: "other" });
    await expect(verifyJwt(token, jwks, jwtOptions)).rejects.toThrow(
      /unexpected "typ"/
    );
  });
});

test("rejects an ML-DSA-44 token with a crit header", async () => {
  const token = await sign("ML-DSA-44", claims(), { crit: ["x"], x: 1 });
  await expect(verifyJwt(token, jwks, jwtOptions)).rejects.toThrow(/crit/);
});

test.each([
  ["missing", undefined],
  ["not a string", 5],
])("rejects an ML-DSA-44 token whose kid is %s", async (_, kid) => {
  // Publish the same key under the token's kid, so that only the kid check can reject it.
  server.keys = fixtures.jwks.keys.map((key) =>
    key.kid === AKP_KID ? { ...key, kid } : key
  );
  const token = await sign("ML-DSA-44", claims(), { kid });
  await expect(verifyJwt(token, jwks, jwtOptions)).rejects.toThrow(
    /no applicable key/
  );
});

test("rejects every other alg", async () => {
  const { publicKey, privateKey } = await jose.generateKeyPair("PS256");
  const jwk = { ...(await jose.exportJWK(publicKey)), kid: "ps" };
  const token = await new jose.SignJWT(claims())
    .setProtectedHeader({ alg: "PS256", kid: "ps", typ: "JWT" })
    .sign(privateKey);
  await expect(
    verifyJwt(token, jose.createLocalJWKSet({ keys: [jwk] }), jwtOptions)
  ).rejects.toThrow(/"alg" .* not allowed/);
});

describe.each(ALGS)("%s claim checks", (alg) => {
  const now = Math.floor(Date.now() / 1000);

  async function authenticate(
    overrides: Record<string, unknown>,
    options?: Parameters<typeof authenticateM2MJwtLocal>[3]
  ) {
    const token = await sign(alg, claims(overrides));
    return authenticateM2MJwtLocal(jwks, jwtOptions, token, options);
  }

  test.each([
    ["a valid token", {}, {}],
    ["an aud string", { aud: PROJECT_ID }, {}],
    ["the base URL issuer", { iss: "https://test.stytch.com" }, {}],
    ["exp within tolerance", { exp: now - 5 }, { clock_tolerance_seconds: 60 }],
    ["nbf within tolerance", { nbf: now + 5 }, { clock_tolerance_seconds: 60 }],
    ["a young token", { iat: now - 30 }, { max_token_age_seconds: 600 }],
    [
      "an old token at current_date",
      { iat: 1000, nbf: 1000, exp: 2000 },
      { current_date: new Date(1500 * 1000) },
    ],
  ])("accepts %s", async (_, overrides, options) => {
    await expect(
      authenticate({ "custom key": "custom value", ...overrides }, options)
    ).resolves.toEqual({
      sub: "subject-test",
      scope: "read:users write:users",
      custom_claims: { "custom key": "custom value" },
    });
  });

  test.each([
    ["expired", { exp: now - 10 }, {}, /"exp" claim timestamp/],
    ["not yet valid", { nbf: now + 120 }, {}, /"nbf" claim timestamp/],
    ["wrong iss", { iss: "stytch.com/other" }, {}, /unexpected "iss"/],
    ["wrong aud", { aud: ["project-test-other"] }, {}, /unexpected "aud"/],
    ["missing aud", { aud: undefined }, {}, /missing required "aud"/],
    [
      "too old",
      { iat: now - 120 },
      { max_token_age_seconds: 60 },
      /jwt_too_old/,
    ],
    ["max age of zero", {}, { max_token_age_seconds: 0 }, /jwt_too_old/],
    [
      "missing iat with a max age",
      { iat: undefined },
      { max_token_age_seconds: 60 },
      /missing iat/,
    ],
  ])("rejects a token: %s", async (_, overrides, options, message) => {
    const promise = authenticate(overrides, options);
    await expect(promise).rejects.toThrow(ClientError);
    await expect(promise).rejects.toThrow(message);
  });
});

describe("JWKS caching", () => {
  const { valid_mldsa, valid_rs256, unknown_kid_mldsa } = fixtures.tokens;
  const verify = (token: string) => verifyJwt(token, jwks, jwtOptions);

  test("both algorithms share one fetch", async () => {
    await verify(valid_rs256.token);
    await verify(valid_mldsa.token);
    await verify(valid_rs256.token);
    expect(server.fetches).toBe(1);
  });

  test("concurrent first lookups of both algorithms share one fetch", async () => {
    await Promise.all([
      verify(valid_mldsa.token),
      verify(valid_rs256.token),
      verify(valid_mldsa.token),
    ]);
    expect(server.fetches).toBe(1);
  });

  test("unknown kids do not refetch during the cooldown", async () => {
    const attempt = () =>
      Promise.all(
        Array.from({ length: 10 }, () =>
          expect(verify(unknown_kid_mldsa.token)).rejects.toThrow(
            /no applicable key/
          )
        )
      );
    await attempt();
    await attempt();
    expect(server.fetches).toBe(1);

    advanceClock(31 * 1000);
    await attempt();
    await attempt();
    expect(server.fetches).toBe(2);
  });

  test("finds a newly published key after the cooldown", async () => {
    server.keys = fixtures.jwks.keys.filter((key) => key.kid !== AKP_KID);
    await expect(verify(valid_mldsa.token)).rejects.toThrow(
      /no applicable key/
    );

    server.keys = fixtures.jwks.keys;
    advanceClock(31 * 1000);
    await expect(verify(valid_mldsa.token)).resolves.toBeTruthy();
    expect(server.fetches).toBe(2);
  });

  test("drops a removed key once the cache expires", async () => {
    await verify(valid_mldsa.token);
    server.keys = fixtures.jwks.keys.filter((key) => key.kid !== AKP_KID);
    advanceClock(11 * 60 * 1000);
    await expect(verify(valid_mldsa.token)).rejects.toThrow(
      /no applicable key/
    );
  });
});

test.each([
  ["empty", ""],
  ["missing", undefined],
  ["not a string", 5],
  ["the wrong length", "AAAA"],
])("an AKP key whose pub is %s does not affect RS256", async (_, pub) => {
  server.keys = [
    { kty: "AKP", alg: "ML-DSA-44", kid: AKP_KID, pub },
    ...fixtures.jwks.keys.filter((key) => key.kid === RSA_KID),
  ];
  const { valid_mldsa, valid_rs256 } = fixtures.tokens;
  await expect(
    verifyJwt(valid_rs256.token, jwks, jwtOptions)
  ).resolves.toBeTruthy();
  await expect(verifyJwt(valid_mldsa.token, jwks, jwtOptions)).rejects.toThrow(
    /no applicable key/
  );
});

test("an AKP key for another alg is not used", async () => {
  server.keys = fixtures.jwks.keys.map((key) =>
    key.kid === AKP_KID ? { ...key, alg: "ML-DSA-65" } : key
  );
  await expect(
    verifyJwt(fixtures.tokens.valid_mldsa.token, jwks, jwtOptions)
  ).rejects.toThrow(/no applicable key/);
});

describe.each(["jwks", "fresh"])(
  "when jose's key set has no %s property",
  (missing) => {
    // Copies the key set function without one of its properties.
    function keySetWithoutProperty(): jose.JWTVerifyGetKey {
      const descriptors = Object.getOwnPropertyDescriptors(jwks);
      delete (descriptors as Record<string, unknown>)[missing];
      const getKey: jose.JWTVerifyGetKey = (header, token) =>
        jwks(header, token);
      for (const name of ["jwks", "fresh"]) {
        const descriptor = (descriptors as PropertyDescriptorMap)[name];
        if (descriptor) {
          Object.defineProperty(getKey, name, descriptor);
        }
      }
      return getKey;
    }

    test("ML-DSA-44 tokens fail with a clear error", async () => {
      await expect(
        verifyJwt(
          fixtures.tokens.valid_mldsa.token,
          keySetWithoutProperty(),
          jwtOptions
        )
      ).rejects.toThrow(/not supported by the installed version of jose/);
    });

    test("RS256 tokens still verify", async () => {
      await expect(
        verifyJwt(
          fixtures.tokens.valid_rs256.token,
          keySetWithoutProperty(),
          jwtOptions
        )
      ).resolves.toBeTruthy();
    });
  }
);

describe.each(ALGS)("every local verification method with %s", (alg) => {
  const stamp = new Date().toISOString();
  const session = {
    "https://stytch.com/session": {
      id: "session-id",
      started_at: stamp,
      last_accessed_at: stamp,
      expires_at: stamp,
      attributes: {},
      authentication_factors: [],
      roles: [],
    },
  };
  const organization = {
    "https://stytch.com/organization": {
      organization_id: "organization-id",
      slug: "acme",
    },
  };
  let config: { project_id: string; secret: string; env: string };

  beforeEach(() => {
    jest.spyOn(console, "warn").mockImplementation();
    config = {
      project_id: PROJECT_ID,
      secret: "secret-test-1",
      env: server.url.href,
    };
  });

  test("sessions.authenticateJwtLocal and authenticateJwt", async () => {
    const { sessions } = new Client(config);
    const session_jwt = await sign(alg, claims(session));
    await expect(
      sessions.authenticateJwtLocal({ session_jwt })
    ).resolves.toMatchObject({ user_id: "subject-test" });
    await expect(
      sessions.authenticateJwt({ session_jwt })
    ).resolves.toMatchObject({ session: { user_id: "subject-test" } });
  });

  test("B2B sessions.authenticateJwtLocal and authenticateJwt", async () => {
    const { sessions } = new B2BClient(config);
    const session_jwt = await sign(
      alg,
      claims({ ...session, ...organization })
    );
    const member_session = {
      member_id: "subject-test",
      organization_id: "organization-id",
    };
    await expect(
      sessions.authenticateJwtLocal({ session_jwt })
    ).resolves.toMatchObject(member_session);
    await expect(
      sessions.authenticateJwt({ session_jwt })
    ).resolves.toMatchObject({ member_session });
  });

  test("m2m.authenticateToken", async () => {
    const access_token = await sign(alg, claims());
    for (const { m2m } of [new Client(config), new B2BClient(config)]) {
      await expect(
        m2m.authenticateToken({
          access_token,
          required_scopes: ["read:users"],
        })
      ).resolves.toMatchObject({ client_id: "subject-test" });
      await expect(
        m2m.authenticateToken({ access_token, required_scopes: ["admin"] })
      ).rejects.toMatchObject({ code: "missing_scopes" });
    }
  });

  test("idp.introspectTokenLocal", async () => {
    const { idp } = new Client(config);
    await expect(
      idp.introspectTokenLocal(await sign(alg, claims({ plan: "pro" })))
    ).resolves.toMatchObject({
      subject: "subject-test",
      scope: "read:users write:users",
      custom_claims: { plan: "pro" },
    });
    await expect(
      idp.introspectTokenLocal(await sign(alg, claims({ exp: 1 })))
    ).rejects.toThrow(/jwt_invalid.*"exp"/);
  });

  test("B2B idp.introspectTokenLocal", async () => {
    const { idp } = new B2BClient(config);
    await expect(
      idp.introspectTokenLocal(await sign(alg, claims(organization)))
    ).resolves.toMatchObject({
      subject: "subject-test",
      organization: { organization_id: "organization-id", slug: "acme" },
    });
    await expect(
      idp.introspectTokenLocal(
        await sign(alg, claims({ ...organization, aud: "other" }))
      )
    ).rejects.toThrow(/jwt_invalid.*"aud"/);
  });
});
