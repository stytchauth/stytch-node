import * as jose from "jose";
/**
 * Verifies a JWT's signature and claims, and returns its payload.
 *
 * The header's alg selects the verification path, and each path only uses its own type of key:
 * RSA keys for RS256 and AKP keys for ML-DSA-44. No other alg is accepted.
 */
export declare function verifyJwt(jwt: string, jwksClient: jose.JWTVerifyGetKey, options: jose.JWTVerifyOptions): Promise<jose.JWTPayload>;
