import type { MiddlewareHandler } from "hono";
import { createLocalJWKSet, errors, jwtVerify, type JWK, type JWTPayload } from "jose";

const FIREBASE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const DEFAULT_JWKS_TTL_MS = 3_600_000;
const MIN_REFRESH_INTERVAL_MS = 60_000;

export interface AuthContext {
  userId: string;
  isGuest: boolean;
}

export interface AppEnv {
  Bindings: Env;
  Variables: {
    auth: AuthContext;
  };
}

interface AuthEnvBindings extends Env {
  ALLOW_TEST_JWKS?: string;
  AUTH_TEST_JWKS?: string;
}

interface CachedJwks {
  keys: JWK[];
  expiresAt: number;
  fetchedAt: number;
}

interface FirebaseJwtPayload extends JWTPayload {
  firebase?: {
    sign_in_provider?: string;
    [key: string]: unknown;
  };
}

// Workers isolate safety: cache only resolved plain JSON, never an in-flight Promise.
let cachedJwks: CachedJwks | null = null;

function parseMaxAgeMs(cacheControl: string | null): number {
  if (!cacheControl) {
    return DEFAULT_JWKS_TTL_MS;
  }
  const match = /max-age=(\d+)/i.exec(cacheControl);
  if (!match) {
    return DEFAULT_JWKS_TTL_MS;
  }
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return DEFAULT_JWKS_TTL_MS;
  }
  return seconds * 1000;
}

async function fetchFirebaseJwks(): Promise<CachedJwks> {
  const response = await fetch(FIREBASE_JWKS_URL, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch Firebase JWKS: HTTP ${response.status}`);
  }
  const body = (await response.json()) as { keys?: unknown };
  if (!body || !Array.isArray(body.keys)) {
    throw new Error("Invalid JWKS payload from Firebase endpoint");
  }
  const now = Date.now();
  const ttlMs = parseMaxAgeMs(response.headers.get("cache-control"));
  const fresh: CachedJwks = {
    keys: body.keys as JWK[],
    fetchedAt: now,
    expiresAt: now + ttlMs,
  };
  cachedJwks = fresh;
  return fresh;
}

async function getFirebaseJwks(forceRefresh = false): Promise<CachedJwks> {
  const now = Date.now();
  if (!forceRefresh && cachedJwks && now < cachedJwks.expiresAt) {
    return cachedJwks;
  }
  return fetchFirebaseJwks();
}

function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) {
    return null;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  if (!match) {
    return null;
  }
  return match[1];
}

function parseTestJwks(raw: string): { keys: JWK[] } {
  const parsed = JSON.parse(raw) as { keys?: unknown };
  if (!parsed || !Array.isArray(parsed.keys)) {
    throw new Error("AUTH_TEST_JWKS must be a JSON object with a keys array");
  }
  return { keys: parsed.keys as JWK[] };
}

export const authMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.path === "/api/health") {
    return next();
  }

  const env = c.env as AuthEnvBindings;
  const projectId = typeof env.FIREBASE_PROJECT_ID === "string" ? env.FIREBASE_PROJECT_ID.trim() : "";
  if (!projectId) {
    console.error(JSON.stringify({ event: "auth_misconfigured", reason: "missing_project_id" }));
    return c.json({ error: "Server authentication not configured" }, 500);
  }

  const token = extractBearerToken(c.req.header("Authorization"));
  if (!token) {
    return c.json({ error: "Unauthorized", code: "MISSING_TOKEN" }, 401);
  }

  const useTestJwks =
    env.ALLOW_TEST_JWKS === "true" &&
    typeof env.AUTH_TEST_JWKS === "string" &&
    env.AUTH_TEST_JWKS.trim().length > 0;

  const verifyOptions = {
    algorithms: ["RS256"],
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
    clockTolerance: 5,
    requiredClaims: ["exp", "sub"],
  };

  try {
    let payload: FirebaseJwtPayload;

    if (useTestJwks) {
      const testJwks = parseTestJwks(env.AUTH_TEST_JWKS!);
      const jwkSet = createLocalJWKSet(testJwks);
      const verified = await jwtVerify<FirebaseJwtPayload>(token, jwkSet, verifyOptions);
      payload = verified.payload;
    } else {
      let current = await getFirebaseJwks(false);
      try {
        const jwkSet = createLocalJWKSet({ keys: current.keys });
        const verified = await jwtVerify<FirebaseJwtPayload>(token, jwkSet, verifyOptions);
        payload = verified.payload;
      } catch (err) {
        const isUnknownKid =
          err instanceof errors.JWKSNoMatchingKey ||
          (typeof err === "object" &&
            err !== null &&
            "code" in err &&
            (err as { code?: unknown }).code === "ERR_JWKS_NO_MATCHING_KEY");

        if (isUnknownKid && Date.now() - current.fetchedAt > MIN_REFRESH_INTERVAL_MS) {
          current = await getFirebaseJwks(true);
          const refreshedSet = createLocalJWKSet({ keys: current.keys });
          const verified = await jwtVerify<FirebaseJwtPayload>(token, refreshedSet, verifyOptions);
          payload = verified.payload;
        } else {
          throw err;
        }
      }
    }

    const sub = payload.sub;
    if (typeof sub !== "string" || sub.trim().length === 0 || sub.length > 128) {
      return c.json({ error: "Unauthorized", code: "INVALID_TOKEN" }, 401);
    }

    const provider = payload.firebase?.sign_in_provider;
    const isGuest = provider === "anonymous";

    c.set("auth", {
      userId: sub,
      isGuest,
    });

    return next();
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "auth_verification_failed",
        path: c.req.path,
        reason: err instanceof Error ? err.message : String(err),
      }),
    );
    return c.json({ error: "Unauthorized", code: "INVALID_TOKEN" }, 401);
  }
};
