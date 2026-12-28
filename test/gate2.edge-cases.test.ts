import { env } from "cloudflare:workers";
import { SignJWT } from "jose";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, diffDays, isValidDateString } from "../src/shared/date";
import { computeDueResponse, computeDueTopicItem } from "../src/shared/spacedRepetition";
import type { Topic, TopicWithStats } from "../src/shared/types";
import { MAX_IMPORT_LOGS, MAX_IMPORT_TOPICS } from "../src/shared/validation";
import { escapeCsvCell } from "../src/worker/lib/csv";
import { cleanupExpiredGuests } from "../src/worker/scheduled/cleanupGuests";
import { fetchWithTestAuth, signTestToken } from "./helpers/auth";

const EDGE_USERS = [
  "edge-csv-user",
  "edge-import-user",
  "edge-unicode-user",
  "edge-scale-user",
  "edge-purged-guest-1",
  "edge-purged-guest-2",
  "x".repeat(128),
];

async function cleanupEdgeUsers() {
  for (const id of EDGE_USERS) {
    await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id).run();
  }
}

function jsonRequest(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  };
}

beforeEach(async () => {
  await cleanupEdgeUsers();
});

afterAll(async () => {
  await cleanupEdgeUsers();
});

describe("Gate 2 Empirical Edge Cases: CSV Formula Neutralization", () => {
  it("neutralizes leading whitespace/control chars before formula triggers and preserves RFC 4180 quoting", () => {
    expect(escapeCsvCell("\t=1+1")).toBe(`"'\t=1+1"`);
    expect(escapeCsvCell("\r=1+1")).toBe(`"'\r=1+1"`);
    expect(escapeCsvCell("   \t+cmd")).toBe(`"'   \t+cmd"`);
    expect(escapeCsvCell(" \r-1+1")).toBe(`"' \r-1+1"`);
    expect(escapeCsvCell("  @SUM(A1)")).toBe(`"'  @SUM(A1)"`);
    expect(escapeCsvCell("\tplain")).toBe(`"'\tplain"`);
    expect(escapeCsvCell("\rplain")).toBe(`"'\rplain"`);
    expect(escapeCsvCell('=HYPERLINK("http://evil.com","click")')).toBe(
      `"'=HYPERLINK(""http://evil.com"",""click"")"`,
    );
  });

  it("neutralizes tab-prefixed formulas via API topic creation and CSV export", async () => {
    const token = await signTestToken({ sub: "edge-csv-user", signInProvider: "password" });
    const tRes = await fetchWithTestAuth(
      "/api/topics",
      jsonRequest("POST", { subject: "\t=1+1", name: "\t@SUM(A1:A2)" }),
      { token },
    );
    expect(tRes.status).toBe(201);
    const { topic } = (await tRes.json()) as { topic: Topic };

    const lRes = await fetchWithTestAuth(
      "/api/logs",
      jsonRequest("POST", {
        topicId: topic.id,
        studiedOn: "2026-05-10",
        type: "study",
        minutes: 25,
      }),
      { token },
    );
    expect(lRes.status).toBe(201);

    const csvRes = await fetchWithTestAuth("/api/export?format=csv", undefined, { token });
    expect(csvRes.status).toBe(200);
    const csvText = await csvRes.text();
    const lines = csvText.trimEnd().split("\r\n");
    // validateSubject/validateTopicName trim leading \t, and csv.ts still neutralizes = and @
    expect(lines[1]).toBe(`"'=1+1","'@SUM(A1:A2)",2026-05-10,study,25`);
  });
});

describe("Gate 2 Empirical Edge Cases: Date & Spaced Repetition", () => {
  it("handles leap-year 2024-02-29 arithmetic and century non-leap year 2100", () => {
    expect(isValidDateString("2024-02-29")).toBe(true);
    expect(isValidDateString("2025-02-29")).toBe(false);
    expect(isValidDateString("2000-02-29")).toBe(true);
    expect(isValidDateString("2100-02-29")).toBe(false);

    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDays("2024-02-29", 1)).toBe("2024-03-01");
    expect(addDays("2024-02-29", 365)).toBe("2025-02-28");
    expect(addDays("2024-02-29", 366)).toBe("2025-03-01");
    expect(diffDays("2024-02-29", "2025-02-28")).toBe(365);

    const leapTopic = { id: 10, subject: "Math", name: "Leap Year" };
    const due = computeDueTopicItem(
      leapTopic,
      [{ id: 1, topicId: 10, studiedOn: "2024-02-29", type: "study" }],
      "2024-03-01",
    );
    expect(due).toMatchObject({
      nextDueOn: "2024-03-01",
      overdueDays: 0,
      status: "due",
    });
  });

  it("handles multiple revisions on the same day, revision-only topics, and asOf before first study", () => {
    const topic = { id: 20, subject: "CS", name: "Same-Day Revisions" };

    // Multiple revisions on same day advance intervals sequentially in id order
    const sameDay = computeDueTopicItem(
      topic,
      [
        { id: 1, topicId: 20, studiedOn: "2026-05-01", type: "study" },
        { id: 2, topicId: 20, studiedOn: "2026-05-01", type: "revision" },
        { id: 3, topicId: 20, studiedOn: "2026-05-01", type: "revision" },
      ],
      "2026-05-01",
    );
    expect(sameDay).toMatchObject({
      firstStudiedOn: "2026-05-01",
      lastRevisedOn: "2026-05-01",
      revisionCount: 2,
      intervalDays: 7,
      nextDueOn: "2026-05-08",
      overdueDays: -7,
      status: "upcoming",
    });

    // Topic with only revision logs falls back to logs[0] as anchor
    const revisionOnly = computeDueTopicItem(
      topic,
      [
        { id: 1, topicId: 20, studiedOn: "2026-05-01", type: "revision" },
        { id: 2, topicId: 20, studiedOn: "2026-05-02", type: "revision" },
      ],
      "2026-05-05",
    );
    expect(revisionOnly).toMatchObject({
      firstStudiedOn: "2026-05-01",
      lastRevisedOn: "2026-05-02",
      revisionCount: 1,
      intervalDays: 3,
      nextDueOn: "2026-05-05",
      overdueDays: 0,
      status: "due",
    });

    // asOf strictly before first log excludes topic
    const beforeStudy = computeDueResponse(
      [topic],
      [{ id: 1, topicId: 20, studiedOn: "2026-05-10", type: "study" }],
      "2026-05-09",
    );
    expect(beforeStudy.due).toEqual([]);
    expect(beforeStudy.upcoming).toEqual([]);
  });
});

describe("Gate 2 Empirical Edge Cases: Import Validation, Unicode Case, and Max-Scale Batching", () => {
  it("rejects duplicate topics differing only by case or leading/trailing whitespace", async () => {
    const token = await signTestToken({ sub: "edge-import-user", signInProvider: "password" });
    const res = await fetchWithTestAuth(
      "/api/import",
      jsonRequest("POST", {
        version: 1,
        mode: "merge",
        topics: [
          { subject: "  Algorithms ", name: " Graph Theory  " },
          { subject: "algorithms", name: "graph theory" },
        ],
        logs: [],
      }),
      { token },
    );
    expect(res.status).toBe(400);
  });

  it("handles Unicode case differences between existing topic and merged import without 500", async () => {
    const token = await signTestToken({ sub: "edge-unicode-user", signInProvider: "password" });

    // Create topic with non-ASCII uppercase character
    const createRes = await fetchWithTestAuth(
      "/api/topics",
      jsonRequest("POST", { subject: "Sprachen", name: "Überblick" }),
      { token },
    );
    expect(createRes.status).toBe(201);

    // Import in merge mode with lowercase "überblick" and a log referencing it
    const mergeRes = await fetchWithTestAuth(
      "/api/import",
      jsonRequest("POST", {
        version: 1,
        mode: "merge",
        topics: [{ subject: "sprachen", name: "überblick" }],
        logs: [
          {
            subject: "sprachen",
            topicName: "überblick",
            studiedOn: "2026-05-10",
            type: "study",
            minutes: 30,
          },
        ],
      }),
      { token },
    );
    // Probe whether this hits 500 NOT NULL constraint failed: study_logs.topic_id
    expect(mergeRes.status).toBe(200);
  });

  it("handles maximum allowed import scale (500 topics + 5000 logs) in a single atomic batch", async () => {
    const token = await signTestToken({ sub: "edge-scale-user", signInProvider: "password" });
    const topics = Array.from({ length: MAX_IMPORT_TOPICS }, (_, i) => ({
      subject: `Subject ${i % 10}`,
      name: `Topic ${i}`,
    }));
    const logs = Array.from({ length: MAX_IMPORT_LOGS }, (_, i) => ({
      subject: `Subject ${(i % MAX_IMPORT_TOPICS) % 10}`,
      topicName: `Topic ${i % MAX_IMPORT_TOPICS}`,
      studiedOn: `2026-05-${String((i % 28) + 1).padStart(2, "0")}`,
      type: i % 2 === 0 ? ("study" as const) : ("revision" as const),
      minutes: 20,
    }));

    const res = await fetchWithTestAuth(
      "/api/import",
      jsonRequest("POST", {
        version: 1,
        mode: "replace",
        topics,
        logs,
      }),
      { token },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      importedTopics: MAX_IMPORT_TOPICS,
      importedLogs: MAX_IMPORT_LOGS,
      skippedTopics: 0,
      mode: "replace",
    });

    const listRes = await fetchWithTestAuth("/api/topics", undefined, { token });
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { topics: TopicWithStats[] };
    expect(listBody.topics.length).toBe(MAX_IMPORT_TOPICS);
  });
});

describe("Gate 2 Empirical Edge Cases: Guest Purge Recovery & Auth Boundaries", () => {
  it("handles POST /api/logs and POST /api/topics cleanly after cron purges an expired guest row", async () => {
    const userId = "edge-purged-guest-1";
    const token = await signTestToken({ sub: userId, signInProvider: "anonymous" });

    // Initialize guest session with seeded topics/logs
    const sessionRes = await fetchWithTestAuth("/api/session", jsonRequest("POST", {}), { token });
    expect(sessionRes.status).toBe(200);

    const topicsRes = await fetchWithTestAuth("/api/topics", undefined, { token });
    const { topics } = (await topicsRes.json()) as { topics: TopicWithStats[] };
    expect(topics.length).toBeGreaterThan(0);
    const oldTopicId = topics[0]!.id;

    // Backdate created_at so cron purges this guest
    await env.DB.prepare("UPDATE users SET created_at = '2026-05-01 00:00:00' WHERE id = ?")
      .bind(userId)
      .run();

    const cleanup = await cleanupExpiredGuests(env.DB, Date.UTC(2026, 4, 15, 0, 0, 0));
    expect(cleanup.deletedUsers).toBeGreaterThanOrEqual(1);

    // Same valid token calls POST /api/logs with deleted old topicId -> 404 (not 500 FK error)
    const logDeletedTopicRes = await fetchWithTestAuth(
      "/api/logs",
      jsonRequest("POST", {
        topicId: oldTopicId,
        studiedOn: "2026-05-15",
        type: "revision",
        minutes: 20,
      }),
      { token },
    );
    expect(logDeletedTopicRes.status).toBe(404);

    // ensureUserRow recreated user row without seeding; creating a new topic + log works
    const newTopicRes = await fetchWithTestAuth(
      "/api/topics",
      jsonRequest("POST", { subject: "Recovery", name: "Post-Purge Topic" }),
      { token },
    );
    expect(newTopicRes.status).toBe(201);
    const { topic: newTopic } = (await newTopicRes.json()) as { topic: Topic };

    const newLogRes = await fetchWithTestAuth(
      "/api/logs",
      jsonRequest("POST", {
        topicId: newTopic.id,
        studiedOn: "2026-05-15",
        type: "study",
        minutes: 30,
      }),
      { token },
    );
    expect(newLogRes.status).toBe(201);
  });

  it("enforces sub length boundaries (128 allowed, 129 rejected) and rejects HS256 tokens", async () => {
    const valid128 = await signTestToken({ sub: "x".repeat(128), signInProvider: "password" });
    const res128 = await fetchWithTestAuth("/api/me", undefined, { token: valid128 });
    expect(res128.status).toBe(200);

    const invalid129 = await signTestToken({ sub: "x".repeat(129), signInProvider: "password" });
    const res129 = await fetchWithTestAuth("/api/me", undefined, { token: invalid129 });
    expect(res129.status).toBe(401);

    const hsToken = await new SignJWT({
      sub: "edge-hs256",
      firebase: { sign_in_provider: "password" },
    })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setIssuer("https://securetoken.google.com/studytrack-placeholder")
      .setAudience("studytrack-placeholder")
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode("secret-key-for-hs256-probe-1234567890"));

    const hsRes = await fetchWithTestAuth("/api/me", undefined, { token: hsToken });
    expect(hsRes.status).toBe(401);
  });
});
