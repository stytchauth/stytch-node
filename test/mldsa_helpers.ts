import * as http from "http";
import { AddressInfo } from "net";
import * as jose from "jose";
import { ml_dsa44 } from "@noble/post-quantum/ml-dsa";
import * as fixtures from "./fixtures/mldsa44_fixtures.json";

export { fixtures };

export type Alg = "RS256" | "ML-DSA-44";

export const PROJECT_ID = fixtures.project_id;
export const RSA_KID = "jwk-test-rsa-22222222-2222-2222-2222-222222222222";
export const AKP_KID = "jwk-test-akp-33333333-3333-3333-3333-333333333333";

// A local HTTP server that serves a JWKS and counts how often it is fetched.
export class JWKSServer {
  keys: unknown[] = fixtures.jwks.keys;
  fetches = 0;
  private server = http.createServer((_, res) => {
    this.fetches += 1;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ keys: this.keys }));
  });

  async start(): Promise<void> {
    await new Promise<void>((resolve) =>
      this.server.listen(0, "127.0.0.1", resolve)
    );
  }

  async stop(): Promise<void> {
    await new Promise((resolve) => this.server.close(resolve));
  }

  get url(): URL {
    const { port } = this.server.address() as AddressInfo;
    return new URL(`http://127.0.0.1:${port}/`);
  }
}

export function claims(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  const now = Math.floor(Date.now() / 1000);
  return {
    sub: "subject-test",
    scope: "read:users write:users",
    iat: now,
    nbf: now,
    exp: now + 300,
    iss: `stytch.com/${PROJECT_ID}`,
    aud: [PROJECT_ID],
    ...overrides,
  };
}

export async function sign(
  alg: Alg,
  payload: Record<string, unknown>,
  headerOverrides: Record<string, unknown> = {}
): Promise<string> {
  const header = {
    alg,
    kid: alg === "RS256" ? RSA_KID : AKP_KID,
    typ: "JWT",
    ...headerOverrides,
  };
  if (alg === "RS256") {
    const key = await jose.importPKCS8(
      fixtures.private_keys.rsa_pkcs8_pem,
      "RS256"
    );
    return new jose.SignJWT(payload).setProtectedHeader(header).sign(key);
  }

  const seed = jose.base64url.decode(fixtures.private_keys.mldsa44_seed_b64url);
  const { secretKey } = ml_dsa44.keygen(seed);
  const signingInput = [header, payload]
    .map((part) => jose.base64url.encode(JSON.stringify(part)))
    .join(".");
  const signature = ml_dsa44.sign(
    secretKey,
    new TextEncoder().encode(signingInput)
  );
  return `${signingInput}.${jose.base64url.encode(signature)}`;
}
