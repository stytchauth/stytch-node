"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.verifyJwt = verifyJwt;
var jose = _interopRequireWildcard(require("jose"));
var _mlDsa = require("@noble/post-quantum/ml-dsa");
function _interopRequireWildcard(e, t) { if ("function" == typeof WeakMap) var r = new WeakMap(), n = new WeakMap(); return (_interopRequireWildcard = function (e, t) { if (!t && e && e.__esModule) return e; var o, i, f = { __proto__: null, default: e }; if (null === e || "object" != typeof e && "function" != typeof e) return f; if (o = t ? n : r) { if (o.has(e)) return o.get(e); o.set(e, f); } for (const t in e) "default" !== t && {}.hasOwnProperty.call(e, t) && ((i = (o = Object.defineProperty) && Object.getOwnPropertyDescriptor(e, t)) && (i.get || i.set) ? o(f, t, i) : f[t] = e[t]); return f; })(e, t); }
const MLDSA44 = "ML-DSA-44";
const MLDSA44_PUBLIC_KEY_BYTES = 1312;

// jose's JWK type has no "pub", the public key field of an AKP key.

/**
 * Verifies a JWT's signature and claims, and returns its payload.
 *
 * The header's alg selects the verification path, and each path only uses its own type of key:
 * RSA keys for RS256 and AKP keys for ML-DSA-44. No other alg is accepted.
 */
async function verifyJwt(jwt, jwksClient, options) {
  if (unverifiedAlg(jwt) === MLDSA44) {
    return verifyMLDSA44Jwt(jwt, jwksClient, options);
  }
  const {
    payload
  } = await jose.jwtVerify(jwt, jwksClient, {
    ...options,
    algorithms: ["RS256"]
  });
  return payload;
}

// Returns undefined for a malformed header, which jose then rejects with a specific error.
function unverifiedAlg(jwt) {
  try {
    return jose.decodeProtectedHeader(jwt).alg;
  } catch {
    return undefined;
  }
}
async function verifyMLDSA44Jwt(jwt, jwksClient, options) {
  const segments = jwt.split(".");
  if (segments.length !== 3) {
    throw new jose.errors.JWSInvalid("Invalid Compact JWS");
  }
  const [encodedHeader, encodedPayload, encodedSignature] = segments;
  const header = jose.decodeProtectedHeader(jwt);
  // RFC 7515 requires rejecting critical extensions that are not understood, and none are here.
  if (header.crit !== undefined) {
    throw new jose.errors.JOSENotSupported('"crit" (Critical) Header Parameter is not supported for ML-DSA-44');
  }
  const publicKey = await findMLDSA44Key(jwksClient, header.kid);

  // The signature is pure ML-DSA over the signing input, with an empty context (RFC 9964).
  const verified = _mlDsa.ml_dsa44.verify(publicKey, new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`), jose.base64url.decode(encodedSignature));
  if (!verified) {
    throw new jose.errors.JWSSignatureVerificationFailed();
  }

  // jose only exposes its claim checks through its decoding functions. Now that the signature is
  // verified, repackaging the payload as an unsecured JWT runs the same checks that RS256 gets.
  const unsecuredHeader = jose.base64url.encode(JSON.stringify({
    typ: header.typ,
    alg: "none"
  }));
  return jose.UnsecuredJWT.decode(`${unsecuredHeader}.${encodedPayload}.`, options).payload;
}

/**
 * Finds an ML-DSA-44 public key by kid in jose's JWKS cache.
 *
 * jose cannot import AKP keys, but its remote key set keeps the raw JWKS. The jwks and fresh
 * properties used to read it are in jose's types but not its documentation, so this is the only
 * place that uses them, and it checks that they exist.
 */
async function findMLDSA44Key(jwksClient, kid) {
  if (typeof kid !== "string") {
    throw new jose.errors.JWKSNoMatchingKey();
  }
  const keySet = jwksClient;
  if (typeof keySet.jwks !== "function" || typeof keySet.fresh !== "boolean") {
    throw new Error("ML-DSA-44 verification is not supported by the installed version of jose");
  }
  let key = keySet.fresh ? selectMLDSA44Key(keySet.jwks(), kid) : undefined;
  if (!key) {
    // Looking up any kid makes jose refresh its cache when a refresh is due. jose rejects the
    // ML-DSA-44 alg before it gets that far, so this asks for an RS256 key and ignores the result.
    try {
      await jwksClient({
        alg: "RS256",
        kid
      }, {
        payload: "",
        signature: ""
      });
    } catch (err) {
      if (!(err instanceof jose.errors.JWKSNoMatchingKey)) {
        throw err;
      }
    }
    key = selectMLDSA44Key(keySet.jwks(), kid);
  }
  if (!key) {
    throw new jose.errors.JWKSNoMatchingKey();
  }
  return key;
}
function selectMLDSA44Key(jwks, kid) {
  const keys = jwks?.keys ?? [];
  for (const jwk of keys) {
    if (jwk.kty === "AKP" && jwk.alg === MLDSA44 && jwk.kid === kid) {
      const publicKey = decodePublicKey(jwk.pub);
      if (publicKey) {
        return publicKey;
      }
    }
  }
  return undefined;
}

// Returns undefined for a malformed key, so that it is treated as missing.
function decodePublicKey(pub) {
  if (typeof pub !== "string") {
    return undefined;
  }
  try {
    const bytes = jose.base64url.decode(pub);
    return bytes.length === MLDSA44_PUBLIC_KEY_BYTES ? bytes : undefined;
  } catch {
    return undefined;
  }
}