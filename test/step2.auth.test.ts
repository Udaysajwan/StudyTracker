import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import {
  addDays,
  diffDays,
  getMondayWeekStart,
  getTodayInKolkata,
  getWeekEnd,
  isValidDateString,
} from "../src/shared/date";
import {
  validateLogType,
  validateMinutes,
  validatePositiveId,
  validateStudiedOn,
  validateSubject,
  validateTopicName,
} from "../src/shared/validation";
import {
  createTestAuthKeyPair,
  DEFAULT_TEST_PROJECT_ID,
  fetchWithTestAuth,
  getSharedTestAuthKeyPair,
  signTestToken,
  type TestAuthKeyPair,
} from "./helpers/auth";

let primaryKeys: TestAuthKeyPair;
let rogueKeys: TestAuthKeyPair;

beforeAll(async () => {
  primaryKeys = await getSharedTestAuthKeyPair();
  rogueKeys = await createTestAuthKeyPair("rogue-key-1");
});

describe("Step 2: Worker Auth Middleware & Health Endpoint", () => {
  it("GET /api/health returns 200 without authentication (including via Worker entrypoint)", async () => {
    const res = await fetchWithTestAuth("/api/health");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      status: string;
      service: string;
      db: string;
      timestamp: string;
    };
    expect(body.status).toBe("ok");
    expect(body.service).toBe("studytrack-api");
    expect(body.db).toBe("connected");
    expect(typeof body.timestamp).toBe("string");

    const entrypointRes = await exports.default.fetch("https://studytrack.test/api/health");
    expect(entrypointRes.status).toBe(200);

    const unauthEntrypointRes = await exports.default.fetch("https://studytrack.test/api/me");
    expect(unauthEntrypointRes.status).toBe(401);
    expect(await unauthEntrypointRes.json()).toEqual({
      error: "Unauthorized",
      code: "MISSING_TOKEN",
    });
  });

  it.each([
    { path: "/api/me", header: undefined },
    { path: "/api/me", header: "" },
    { path: "/api/me", header: "Basic dXNlcjpwYXNz" },
    { path: "/api/me", header: "Bearer" },
    { path: "/api/me", header: "Bearer   " },
    { path: "/api/topics", header: undefined },
    { path: "/api/topics", header: "Token abc.def.ghi" },
  ])(
    "returns 401 MISSING_TOKEN for $path with Authorization=$header",
    async ({ path, header }) => {
      const headers = new Headers();
      if (header !== undefined) {
        headers.set("Authorization", header);
      }
      const res = await fetchWithTestAuth(path, { headers });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({
        error: "Unauthorized",
        code: "MISSING_TOKEN",
      });
    },
  );

  it.each([
    {
      name: "invalid signature (signed with untrusted keypair)",
      makeToken: () =>
        signTestToken(
          {
            sub: "user-rogue",
            kid: primaryKeys.kid,
            privateKey: rogueKeys.privateKey,
            signInProvider: "google.com",
          },
          primaryKeys,
        ),
    },
    {
      name: "expired token beyond clock tolerance",
      makeToken: () =>
        signTestToken({
          sub: "user-expired",
          issuedAtSeconds: Math.floor(Date.now() / 1000) - 7200,
          expiresInSeconds: 60,
          signInProvider: "google.com",
        }),
    },
    {
      name: "wrong issuer",
      makeToken: () =>
        signTestToken({
          sub: "user-wrong-iss",
          issuer: `https://securetoken.google.com/wrong-project`,
          signInProvider: "google.com",
        }),
    },
    {
      name: "wrong audience",
      makeToken: () =>
        signTestToken({
          sub: "user-wrong-aud",
          audience: "other-firebase-project",
          signInProvider: "google.com",
        }),
    },
    {
      name: "missing sub claim",
      makeToken: () =>
        signTestToken({
          sub: null,
          signInProvider: "google.com",
        }),
    },
    {
      name: "empty sub claim",
      makeToken: () =>
        signTestToken({
          sub: "   ",
          signInProvider: "google.com",
        }),
    },
    {
      name: "unknown kid",
      makeToken: () =>
        signTestToken({
          sub: "user-unknown-kid",
          kid: "unknown-kid-999",
          signInProvider: "google.com",
        }),
    },
    {
      name: "malformed non-JWT bearer string",
      makeToken: async () => "not-a-jwt",
    },
  ])("returns 401 INVALID_TOKEN on /api/me for $name", async ({ makeToken }) => {
    const token = await makeToken();
    const res = await fetchWithTestAuth("/api/me", undefined, { token });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: "Unauthorized",
      code: "INVALID_TOKEN",
    });
  });

  it.each([
    { provider: "google.com", sub: "google-uid-123", expectedGuest: false },
    { provider: "password", sub: "email-uid-456", expectedGuest: false },
    { provider: "anonymous", sub: "guest-uid-789", expectedGuest: true },
  ])(
    "accepts valid RS256 token for provider=$provider with isGuest=$expectedGuest",
    async ({ provider, sub, expectedGuest }) => {
      const token = await signTestToken({
        sub,
        projectId: DEFAULT_TEST_PROJECT_ID,
        signInProvider: provider,
      });
      const res = await fetchWithTestAuth("/api/me", undefined, { token });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        userId: sub,
        isGuest: expectedGuest,
      });
    },
  );

  it("passes auth middleware for valid token on unimplemented /api/nonexistent-route and returns 404", async () => {
    const token = await signTestToken({
      sub: "user-404-check",
      signInProvider: "password",
    });
    const res = await fetchWithTestAuth("/api/nonexistent-route", undefined, { token });
    expect(res.status).toBe(404);
  });
});

describe("Step 2: D1 Schema, Constraints & Cascade Deletes", () => {
  it("contains expected tables and indexes from 0001_init.sql", async () => {
    const rows = await env.DB.prepare(
      `SELECT type, name FROM sqlite_master WHERE type IN ('table', 'index')`,
    ).all<{ type: string; name: string }>();

    const names = new Set((rows.results ?? []).map((r) => `${r.type}:${r.name}`));
    expect(names.has("table:users")).toBe(true);
    expect(names.has("table:topics")).toBe(true);
    expect(names.has("table:study_logs")).toBe(true);
    expect(names.has("index:idx_topics_user")).toBe(true);
    expect(names.has("index:idx_logs_topic_date")).toBe(true);
  });

  it("enforces CHECK constraints on study_logs.type and study_logs.minutes", async () => {
    const userId = "schema-check-user";
    await env.DB.prepare("INSERT INTO users (id, is_guest) VALUES (?, 0)")
      .bind(userId)
      .run();
    const topicResult = await env.DB.prepare(
      "INSERT INTO topics (user_id, subject, name) VALUES (?, ?, ?)",
    )
      .bind(userId, "Math", "Linear Algebra")
      .run();
    const topicId = Number(topicResult.meta.last_row_id);

    await expect(
      env.DB.prepare(
        "INSERT INTO study_logs (topic_id, studied_on, type, minutes) VALUES (?, '2026-05-01', 'quiz', 30)",
      )
        .bind(topicId)
        .run(),
    ).rejects.toThrow();

    await expect(
      env.DB.prepare(
        "INSERT INTO study_logs (topic_id, studied_on, type, minutes) VALUES (?, '2026-05-01', 'study', 0)",
      )
        .bind(topicId)
        .run(),
    ).rejects.toThrow();

    await expect(
      env.DB.prepare(
        "INSERT INTO study_logs (topic_id, studied_on, type, minutes) VALUES (?, '2026-05-01', 'revision', -5)",
      )
        .bind(topicId)
        .run(),
    ).rejects.toThrow();

    await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(userId).run();
  });

  it("cascades deletes from users -> topics -> study_logs", async () => {
    const userId = "cascade-check-user";
    await env.DB.prepare("INSERT INTO users (id, is_guest) VALUES (?, 1)")
      .bind(userId)
      .run();

    const topicRes = await env.DB.prepare(
      "INSERT INTO topics (user_id, subject, name) VALUES (?, ?, ?)",
    )
      .bind(userId, "Physics", "Electromagnetism")
      .run();
    const topicId = Number(topicRes.meta.last_row_id);

    await env.DB.prepare(
      "INSERT INTO study_logs (topic_id, studied_on, type, minutes) VALUES (?, '2026-05-01', 'study', 45)",
    )
      .bind(topicId)
      .run();

    await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(userId).run();

    const remainingTopics = await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM topics WHERE id = ?",
    )
      .bind(topicId)
      .first<{ count: number }>();
    const remainingLogs = await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM study_logs WHERE topic_id = ?",
    )
      .bind(topicId)
      .first<{ count: number }>();

    expect(remainingTopics?.count).toBe(0);
    expect(remainingLogs?.count).toBe(0);
  });
});

describe("Step 2: Shared Validation & Asia/Kolkata Date Helpers", () => {
  it("rejects newlines, carriage returns, and null bytes in subject and topicName", () => {
    for (const bad of ["Math\nCS", "Math\rCS", "Math\0CS", "   ", ""]) {
      expect(validateSubject(bad).ok).toBe(false);
      expect(validateTopicName(bad).ok).toBe(false);
    }
    expect(validateSubject("  Computer Science  ")).toEqual({
      ok: true,
      value: "Computer Science",
    });
    expect(validateTopicName("  Dynamic Programming  ")).toEqual({
      ok: true,
      value: "Dynamic Programming",
    });
  });

  it("rejects invalid calendar dates like 2026-02-30 and accepts valid dates", () => {
    expect(validateStudiedOn("2026-02-30").ok).toBe(false);
    expect(validateStudiedOn("2026-13-01").ok).toBe(false);
    expect(validateStudiedOn("1999-12-31").ok).toBe(false);
    expect(validateStudiedOn("2026-02-28")).toEqual({
      ok: true,
      value: "2026-02-28",
    });
    expect(isValidDateString("2024-02-29")).toBe(true);
    expect(isValidDateString("2025-02-29")).toBe(false);
  });

  it("validates log types, minutes, and positive integer IDs", () => {
    expect(validateLogType("study")).toEqual({ ok: true, value: "study" });
    expect(validateLogType("revision")).toEqual({ ok: true, value: "revision" });
    expect(validateLogType("other").ok).toBe(false);

    expect(validateMinutes(1)).toEqual({ ok: true, value: 1 });
    expect(validateMinutes(1440)).toEqual({ ok: true, value: 1440 });
    expect(validateMinutes(0).ok).toBe(false);
    expect(validateMinutes(1441).ok).toBe(false);
    expect(validateMinutes(12.5).ok).toBe(false);

    expect(validatePositiveId(42)).toEqual({ ok: true, value: 42 });
    expect(validatePositiveId("42")).toEqual({ ok: true, value: 42 });
    expect(validatePositiveId(0).ok).toBe(false);
    expect(validatePositiveId(-3).ok).toBe(false);
  });

  it("computes Asia/Kolkata (UTC+05:30) midnight boundary and Monday-start weeks", () => {
    // 18:29:59 UTC == 23:59:59 IST (same calendar date)
    expect(getTodayInKolkata(new Date("2026-05-01T18:29:59.000Z"))).toBe("2026-05-01");
    // 18:30:00 UTC == 00:00:00 IST next day
    expect(getTodayInKolkata(new Date("2026-05-01T18:30:00.000Z"))).toBe("2026-05-02");

    // 2026-05-03 is a Sunday -> Monday of that week is 2026-04-27
    expect(getMondayWeekStart("2026-05-03")).toBe("2026-04-27");
    expect(getWeekEnd("2026-04-27")).toBe("2026-05-03");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(diffDays("2026-04-27", "2026-05-03")).toBe(6);
  });
});
