import { Hono } from "hono";
import type { AuthUser } from "../../shared/types";
import { MAX_STANDARD_BODY_BYTES } from "../../shared/validation";
import { ensureUserRow, queryFirst } from "../lib/db";
import { seedGuestSampleData } from "../lib/seedGuest";
import type { AppEnv } from "../middleware/auth";

interface UserRow {
  id: string;
  is_guest: number;
  created_at: string;
}

const sessionRoutes = new Hono<AppEnv>();

sessionRoutes.post("/", async (c) => {
  const contentLengthHeader = c.req.header("Content-Length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_STANDARD_BODY_BYTES) {
      return c.json({ error: "Payload too large" }, 413);
    }
  }

  const rawBody = await c.req.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_STANDARD_BODY_BYTES) {
    return c.json({ error: "Payload too large" }, 413);
  }

  if (rawBody.trim().length > 0) {
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        return c.json({ error: "Request body must be a JSON object" }, 400);
      }
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
  }

  const { userId, isGuest } = c.get("auth");

  const created = await ensureUserRow(c.env.DB, userId, isGuest);
  let seeded = false;

  if (created && isGuest) {
    await seedGuestSampleData(c.env.DB, userId);
    seeded = true;
  }

  const row = await queryFirst<UserRow>(
    c.env.DB,
    "SELECT id, is_guest, created_at FROM users WHERE id = ?",
    [userId],
  );

  if (!row) {
    console.error(JSON.stringify({ event: "session_user_missing", userId }));
    return c.json({ error: "Failed to initialize user session" }, 500);
  }

  const user: AuthUser = {
    id: row.id,
    isGuest: row.is_guest === 1,
    createdAt: row.created_at,
  };

  return c.json({
    user,
    created,
    seeded,
  });
});

export default sessionRoutes;
