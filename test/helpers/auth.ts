import { env } from "cloudflare:workers";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import app from "../../src/worker/index";

export const DEFAULT_TEST_PROJECT_ID = env.FIREBASE_PROJECT_ID || "studytrack-placeholder";
export const DEFAULT_TEST_KID = "test-rs256-key-1";

export interface TestAuthKeyPair {
  kid: string;
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  publicJwk: JWK;
  jwksJson: string;
}

export interface SignTestTokenOptions {
  sub?: string | null;
  projectId?: string;
  issuer?: string;
  audience?: string;
  signInProvider?: string;
  expiresInSeconds?: number;
  issuedAtSeconds?: number;
  kid?: string;
  privateKey?: CryptoKey;
  extraClaims?: Record<string, unknown>;
}

let cachedKeyPairPromise: Promise<TestAuthKeyPair> | null = null;

export async function createTestAuthKeyPair(
  kid: string = DEFAULT_TEST_KID,
): Promise<TestAuthKeyPair> {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const exported = await exportJWK(publicKey);
  const publicJwk: JWK = {
    ...exported,
    kid,
    use: "sig",
    alg: "RS256",
  };
  return {
    kid,
    privateKey,
    publicKey,
    publicJwk,
    jwksJson: JSON.stringify({ keys: [publicJwk] }),
  };
}

export function getSharedTestAuthKeyPair(): Promise<TestAuthKeyPair> {
  if (!cachedKeyPairPromise) {
    cachedKeyPairPromise = createTestAuthKeyPair(DEFAULT_TEST_KID);
  }
  return cachedKeyPairPromise;
}

export async function signTestToken(
  options: SignTestTokenOptions = {},
  keyPair?: TestAuthKeyPair,
): Promise<string> {
  const resolvedKeys = keyPair ?? (await getSharedTestAuthKeyPair());
  const projectId = options.projectId ?? DEFAULT_TEST_PROJECT_ID;
  const nowSeconds = Math.floor(Date.now() / 1000);
  const iat = options.issuedAtSeconds ?? nowSeconds;
  const exp = iat + (options.expiresInSeconds ?? 3600);

  const payload: Record<string, unknown> = {
    auth_time: iat,
    ...options.extraClaims,
  };

  if (options.sub !== null) {
    payload.sub = options.sub ?? "test-user-1";
  }
  if (options.signInProvider !== undefined) {
    payload.firebase = { sign_in_provider: options.signInProvider };
  }

  return new SignJWT(payload)
    .setProtectedHeader({
      alg: "RS256",
      typ: "JWT",
      kid: options.kid ?? resolvedKeys.kid,
    })
    .setIssuer(options.issuer ?? `https://securetoken.google.com/${projectId}`)
    .setAudience(options.audience ?? projectId)
    .setIssuedAt(iat)
    .setExpirationTime(exp)
    .sign(options.privateKey ?? resolvedKeys.privateKey);
}

export function createTestAuthEnv(jwksJson: string, overrides: Record<string, unknown> = {}): Env {
  return {
    ...env,
    ALLOW_TEST_JWKS: "true",
    AUTH_TEST_JWKS: jwksJson,
    ...overrides,
  } as Env;
}

export async function fetchWithTestAuth(
  input: string | URL | Request,
  init?: RequestInit,
  options?: {
    jwksJson?: string;
    token?: string;
    envOverrides?: Record<string, unknown>;
  },
): Promise<Response> {
  const keyPair = await getSharedTestAuthKeyPair();
  const jwksJson = options?.jwksJson ?? keyPair.jwksJson;
  const testEnv = createTestAuthEnv(jwksJson, options?.envOverrides);

  const request =
    input instanceof Request
      ? input
      : new Request(
          typeof input === "string" && input.startsWith("/")
            ? `https://studytrack.test${input}`
            : input,
          init,
        );

  if (options?.token) {
    request.headers.set("Authorization", `Bearer ${options.token}`);
  }

  return app.fetch(request, testEnv);
}
