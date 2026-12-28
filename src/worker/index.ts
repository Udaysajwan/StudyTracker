import { Hono } from "hono";
import { apiRateLimitMiddleware } from "./lib/rateLimit";
import { authMiddleware, type AppEnv } from "./middleware/auth";
import dueRoutes from "./routes/due";
import exportRoutes from "./routes/export";
import importRoutes from "./routes/import";
import logsRoutes from "./routes/logs";
import reportsRoutes from "./routes/reports";
import sessionRoutes from "./routes/session";
import topicsRoutes from "./routes/topics";
import { handleScheduled } from "./scheduled/cleanupGuests";

const app = new Hono<AppEnv>();

app.get("/api/health", async (c) => {
  try {
    const result = await c.env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
    return c.json({
      status: "ok",
      service: "studytrack-api",
      db: result?.ok === 1 ? "connected" : "unexpected",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error(JSON.stringify({ event: "health_check_error", error: String(err) }));
    return c.json({ status: "error", db: "unavailable" }, 500);
  }
});

app.use("/api/*", authMiddleware);
app.use("/api/*", apiRateLimitMiddleware);

app.route("/api/session", sessionRoutes);
app.route("/api/topics", topicsRoutes);
app.route("/api/logs", logsRoutes);
app.route("/api/due", dueRoutes);
app.route("/api/reports", reportsRoutes);
app.route("/api/export", exportRoutes);
app.route("/api/import", importRoutes);

app.get("/api/me", (c) => {
  const auth = c.get("auth");
  return c.json({
    userId: auth.userId,
    isGuest: auth.isGuest,
  });
});

app.all("/api/*", (c) => {
  return c.json({ error: "Not found" }, 404);
});

const worker = {
  fetch: (
    request: Request,
    env: Env,
    ctx?: ExecutionContext,
  ): Response | Promise<Response> => app.fetch(request, env, ctx),
  scheduled: handleScheduled,
} satisfies ExportedHandler<Env>;

export { app };
export default worker;
