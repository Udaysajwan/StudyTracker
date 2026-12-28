import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../middleware/auth";

export const apiRateLimitMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.path === "/api/health") {
    return next();
  }

  const limiter = c.env.API_RATE_LIMITER;
  if (!limiter) {
    return next();
  }

  const { userId } = c.get("auth");
  const { success } = await limiter.limit({ key: userId });
  if (!success) {
    console.warn(
      JSON.stringify({
        event: "rate_limited",
        scope: "api",
        userId,
        path: c.req.path,
      }),
    );
    return c.json(
      {
        error: "Rate limit exceeded. Please try again shortly.",
        code: "RATE_LIMITED",
      },
      429,
    );
  }

  return next();
};

export async function checkImportRateLimit(
  limiter: RateLimit | undefined,
  userId: string,
): Promise<boolean> {
  if (!limiter) {
    return true;
  }
  const { success } = await limiter.limit({ key: `import:${userId}` });
  return success;
}
