import { env } from "cloudflare:workers";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, getTodayInKolkata, isValidDateString } from "../src/shared/date";
import type { AuthUser } from "../src/shared/types";
import { MAX_STANDARD_BODY_BYTES } from "../src/shared/validation";
import { fetchWithTestAuth, signTestToken } from "./helpers/auth";

interface SessionResponse {
  user: AuthUser;
  created: boolean;
  seeded: boolean;
}

const TEST_USER_IDS = [
  "guest-a",
  "guest-b",
  "regular-google-user",
  "regular-password-user",
  "oversize-user",
];

async function cleanupTestUsers() {
  for (const id of TEST_USER_IDS) {
    await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id).run();
  }
}

beforeEach(async () => {
  await cleanupTestUsers();
});

afterAll(async () => {
  await cleanupTestUsers();
});

describe("Step 3: POST /api/session & Isolated Guest Seeding", () => {
  it("returns 401 for unauthenticated POST /api/session", async () => {
    const res = await fetchWithTestAuth("/api/session", { method: "POST" });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: "Unauthorized",
      code: "MISSING_TOKEN",
    });
  });

  it("creates isolated sample datasets for two distinct guest tokens", async () => {
    const [tokenA, tokenB] = await Promise.all([
      signTestToken({ sub: "guest-a", signInProvider: "anonymous" }),
      signTestToken({ sub: "guest-b", signInProvider: "anonymous" }),
    ]);

    const [resA, resB] = await Promise.all([
      fetchWithTestAuth(
        "/api/session",
        { method: "POST", body: JSON.stringify({}), headers: { "Content-Type": "application/json" } },
        { token: tokenA },
      ),
      fetchWithTestAuth("/api/session", { method: "POST" }, { token: tokenB }),
    ]);

    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);

    const bodyA = (await resA.json()) as SessionResponse;
    const bodyB = (await resB.json()) as SessionResponse;

    expect(bodyA.created).toBe(true);
    expect(bodyA.seeded).toBe(true);
    expect(bodyA.user.id).toBe("guest-a");
    expect(bodyA.user.isGuest).toBe(true);
    expect(typeof bodyA.user.createdAt).toBe("string");

    expect(bodyB.created).toBe(true);
    expect(bodyB.seeded).toBe(true);
    expect(bodyB.user.id).toBe("guest-b");
    expect(bodyB.user.isGuest).toBe(true);
    expect(typeof bodyB.user.createdAt).toBe("string");

    const topicsA = (
      await env.DB.prepare("SELECT id, user_id, subject, name FROM topics WHERE user_id = ?")
        .bind("guest-a")
        .all<{ id: number; user_id: string; subject: string; name: string }>()
    ).results ?? [];
    const topicsB = (
      await env.DB.prepare("SELECT id, user_id, subject, name FROM topics WHERE user_id = ?")
        .bind("guest-b")
        .all<{ id: number; user_id: string; subject: string; name: string }>()
    ).results ?? [];

    expect(topicsA.length).toBeGreaterThan(0);
    expect(topicsB.length).toBe(topicsA.length);
    expect(topicsA.every((t) => t.user_id === "guest-a")).toBe(true);
    expect(topicsB.every((t) => t.user_id === "guest-b")).toBe(true);

    const idsA = new Set(topicsA.map((t) => t.id));
    for (const topicB of topicsB) {
      expect(idsA.has(topicB.id)).toBe(false);
    }

    const logsA = (
      await env.DB.prepare(
        `SELECT l.id, l.topic_id, l.studied_on, l.type, l.minutes, t.user_id
         FROM study_logs l
         JOIN topics t ON t.id = l.topic_id
         WHERE t.user_id = ?`,
      )
        .bind("guest-a")
        .all<{
          id: number;
          topic_id: number;
          studied_on: string;
          type: string;
          minutes: number;
          user_id: string;
        }>()
    ).results ?? [];
    const logsB = (
      await env.DB.prepare(
        `SELECT l.id, l.topic_id, l.studied_on, l.type, l.minutes, t.user_id
         FROM study_logs l
         JOIN topics t ON t.id = l.topic_id
         WHERE t.user_id = ?`,
      )
        .bind("guest-b")
        .all<{
          id: number;
          topic_id: number;
          studied_on: string;
          type: string;
          minutes: number;
          user_id: string;
        }>()
    ).results ?? [];

    expect(logsA.length).toBeGreaterThan(0);
    expect(logsB.length).toBe(logsA.length);

    const todayIst = getTodayInKolkata();
    const earliestExpected = addDays(todayIst, -30);

    for (const log of logsA) {
      expect(idsA.has(log.topic_id)).toBe(true);
      expect(isValidDateString(log.studied_on)).toBe(true);
      expect(log.studied_on >= earliestExpected && log.studied_on <= todayIst).toBe(true);
      expect(log.minutes).toBeGreaterThan(0);
      expect(["study", "revision"]).toContain(log.type);
    }
    for (const log of logsB) {
      expect(idsA.has(log.topic_id)).toBe(false);
    }
  });

  it("is idempotent when re-called for an existing guest user (no duplicate seeding)", async () => {
    const token = await signTestToken({ sub: "guest-a", signInProvider: "anonymous" });

    const first = await fetchWithTestAuth("/api/session", { method: "POST" }, { token });
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as SessionResponse;
    expect(firstBody.created).toBe(true);
    expect(firstBody.seeded).toBe(true);

    const initialTopicCount = await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM topics WHERE user_id = ?",
    )
      .bind("guest-a")
      .first<{ count: number }>();
    const initialLogCount = await env.DB.prepare(
      `SELECT COUNT(*) AS count
       FROM study_logs l
       JOIN topics t ON t.id = l.topic_id
       WHERE t.user_id = ?`,
    )
      .bind("guest-a")
      .first<{ count: number }>();

    const second = await fetchWithTestAuth("/api/session", { method: "POST" }, { token });
    expect(second.status).toBe(200);
    const secondBody = (await second.json()) as SessionResponse;
    expect(secondBody.created).toBe(false);
    expect(secondBody.seeded).toBe(false);
    expect(secondBody.user).toEqual(firstBody.user);

    const finalTopicCount = await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM topics WHERE user_id = ?",
    )
      .bind("guest-a")
      .first<{ count: number }>();
    const finalLogCount = await env.DB.prepare(
      `SELECT COUNT(*) AS count
       FROM study_logs l
       JOIN topics t ON t.id = l.topic_id
       WHERE t.user_id = ?`,
    )
      .bind("guest-a")
      .first<{ count: number }>();

    expect(finalTopicCount?.count).toBe(initialTopicCount?.count);
    expect(finalLogCount?.count).toBe(initialLogCount?.count);
  });

  it.each([
    { sub: "regular-google-user", provider: "google.com" },
    { sub: "regular-password-user", provider: "password" },
  ])(
    "creates non-guest user ($provider) without seeding sample topics or logs",
    async ({ sub, provider }) => {
      const token = await signTestToken({ sub, signInProvider: provider });

      const res = await fetchWithTestAuth("/api/session", { method: "POST" }, { token });
      expect(res.status).toBe(200);
      const body = (await res.json()) as SessionResponse;

      expect(body.created).toBe(true);
      expect(body.seeded).toBe(false);
      expect(body.user.id).toBe(sub);
      expect(body.user.isGuest).toBe(false);

      const topicCount = await env.DB.prepare(
        "SELECT COUNT(*) AS count FROM topics WHERE user_id = ?",
      )
        .bind(sub)
        .first<{ count: number }>();
      const logCount = await env.DB.prepare(
        `SELECT COUNT(*) AS count
         FROM study_logs l
         JOIN topics t ON t.id = l.topic_id
         WHERE t.user_id = ?`,
      )
        .bind(sub)
        .first<{ count: number }>();

      expect(topicCount?.count).toBe(0);
      expect(logCount?.count).toBe(0);
    },
  );

  it("returns 413 when POST /api/session body exceeds 16 KB", async () => {
    const token = await signTestToken({ sub: "oversize-user", signInProvider: "password" });
    const oversizedPayload = JSON.stringify({ pad: "x".repeat(MAX_STANDARD_BODY_BYTES + 128) });

    const res = await fetchWithTestAuth(
      "/api/session",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: oversizedPayload,
      },
      { token },
    );

    expect(res.status).toBe(413);
  });
});
