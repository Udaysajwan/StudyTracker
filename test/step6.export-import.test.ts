import { env } from "cloudflare:workers";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type {
  ExportPayloadV1,
  StudyLogWithTopic,
  Topic,
  TopicWithStats,
} from "../src/shared/types";
import { MAX_IMPORT_BODY_BYTES, MAX_IMPORT_TOPICS } from "../src/shared/validation";
import { escapeCsvCell } from "../src/worker/lib/csv";
import { fetchWithTestAuth, signTestToken } from "./helpers/auth";

const TEST_USER_IDS = [
  "step6-user-a",
  "step6-user-b",
  "step6-csv-user",
  "step6-chunk-user",
  "step6-val-user",
  "step6-ratelimit-user",
];

async function cleanupStep6Users() {
  for (const id of TEST_USER_IDS) {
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
  await cleanupStep6Users();
});

afterAll(async () => {
  await cleanupStep6Users();
});

describe("Step 6: JSON/CSV Export, Formula Neutralization, Atomic Import & Rate Limits", () => {
  it("exports JSON (including 0-log topics) and restores identically into an empty account", async () => {
    const [tokenA, tokenB] = await Promise.all([
      signTestToken({ sub: "step6-user-a", signInProvider: "password" }),
      signTestToken({ sub: "step6-user-b", signInProvider: "google.com" }),
    ]);

    const t1 = (
      (await (
        await fetchWithTestAuth(
          "/api/topics",
          jsonRequest("POST", { subject: "Algorithms", name: "DP" }),
          { token: tokenA },
        )
      ).json()) as { topic: Topic }
    ).topic;
    const t2 = (
      (await (
        await fetchWithTestAuth(
          "/api/topics",
          jsonRequest("POST", { subject: "Systems", name: "Empty Topic" }),
          { token: tokenA },
        )
      ).json()) as { topic: Topic }
    ).topic;
    expect(t2.name).toBe("Empty Topic");

    await fetchWithTestAuth(
      "/api/logs",
      jsonRequest("POST", {
        topicId: t1.id,
        studiedOn: "2026-05-01",
        type: "study",
        minutes: 50,
      }),
      { token: tokenA },
    );
    await fetchWithTestAuth(
      "/api/logs",
      jsonRequest("POST", {
        topicId: t1.id,
        studiedOn: "2026-05-02",
        type: "revision",
        minutes: 25,
      }),
      { token: tokenA },
    );

    const exportRes = await fetchWithTestAuth("/api/export?format=json", undefined, {
      token: tokenA,
    });
    expect(exportRes.status).toBe(200);
    const exported = (await exportRes.json()) as ExportPayloadV1;

    expect(exported.version).toBe(1);
    expect(exported.timezone).toBe("Asia/Kolkata");
    expect(exported.topics).toEqual([
      { subject: "Algorithms", name: "DP" },
      { subject: "Systems", name: "Empty Topic" },
    ]);
    expect(exported.logs).toEqual([
      {
        subject: "Algorithms",
        topicName: "DP",
        studiedOn: "2026-05-02",
        type: "revision",
        minutes: 25,
      },
      {
        subject: "Algorithms",
        topicName: "DP",
        studiedOn: "2026-05-01",
        type: "study",
        minutes: 50,
      },
    ]);

    // Empty User B restores exported payload
    const importRes = await fetchWithTestAuth(
      "/api/import",
      jsonRequest("POST", exported),
      { token: tokenB },
    );
    expect(importRes.status).toBe(200);
    expect(await importRes.json()).toEqual({
      importedTopics: 2,
      importedLogs: 2,
      skippedTopics: 0,
      mode: "merge",
    });

    const topicsA = (
      (await (
        await fetchWithTestAuth("/api/topics", undefined, { token: tokenA })
      ).json()) as { topics: TopicWithStats[] }
    ).topics.map(({ subject, name, totalLogs, totalMinutes, lastStudiedOn }) => ({
      subject,
      name,
      totalLogs,
      totalMinutes,
      lastStudiedOn,
    }));
    const topicsB = (
      (await (
        await fetchWithTestAuth("/api/topics", undefined, { token: tokenB })
      ).json()) as { topics: TopicWithStats[] }
    ).topics.map(({ subject, name, totalLogs, totalMinutes, lastStudiedOn }) => ({
      subject,
      name,
      totalLogs,
      totalMinutes,
      lastStudiedOn,
    }));
    expect(topicsB).toEqual(topicsA);

    const logsA = (
      (await (
        await fetchWithTestAuth("/api/logs", undefined, { token: tokenA })
      ).json()) as { logs: StudyLogWithTopic[] }
    ).logs.map(({ subject, topicName, studiedOn, type, minutes }) => ({
      subject,
      topicName,
      studiedOn,
      type,
      minutes,
    }));
    const logsB = (
      (await (
        await fetchWithTestAuth("/api/logs", undefined, { token: tokenB })
      ).json()) as { logs: StudyLogWithTopic[] }
    ).logs.map(({ subject, topicName, studiedOn, type, minutes }) => ({
      subject,
      topicName,
      studiedOn,
      type,
      minutes,
    }));
    expect(logsB).toEqual(logsA);
  });

  it("supports merge vs replace modes, multi-chunk batching (>13 logs), and atomic 400 validation", async () => {
    const token = await signTestToken({ sub: "step6-chunk-user", signInProvider: "password" });

    // Seed initial topic + log
    const initTopic = (
      (await (
        await fetchWithTestAuth(
          "/api/topics",
          jsonRequest("POST", { subject: "Math", name: "Linear Algebra" }),
          { token },
        )
      ).json()) as { topic: Topic }
    ).topic;
    await fetchWithTestAuth(
      "/api/logs",
      jsonRequest("POST", {
        topicId: initTopic.id,
        studiedOn: "2026-04-01",
        type: "study",
        minutes: 40,
      }),
      { token },
    );

    // Default merge mode reuses existing case-insensitive topic (skippedTopics: 1) and appends logs
    const mergeRes = await fetchWithTestAuth(
      "/api/import",
      jsonRequest("POST", {
        version: 1,
        topics: [
          { subject: "math", name: "linear algebra" },
          { subject: "Math", name: "Probability" },
        ],
        logs: [
          {
            subject: "math",
            topicName: "linear algebra",
            studiedOn: "2026-04-02",
            type: "revision",
            minutes: 20,
          },
          {
            subject: "Math",
            topicName: "Probability",
            studiedOn: "2026-04-03",
            type: "study",
            minutes: 35,
          },
        ],
      }),
      { token },
    );
    expect(mergeRes.status).toBe(200);
    expect(await mergeRes.json()).toEqual({
      importedTopics: 1,
      importedLogs: 2,
      skippedTopics: 1,
      mode: "merge",
    });

    // Replace mode with 28 logs (>13) exercises multi-statement chunking (13 + 13 + 2)
    const manyLogs = Array.from({ length: 28 }, (_, i) => ({
      subject: "Physics",
      topicName: "Optics",
      studiedOn: `2026-05-${String((i % 28) + 1).padStart(2, "0")}`,
      type: i === 0 ? ("study" as const) : ("revision" as const),
      minutes: 15 + (i % 10),
    }));
    const replaceRes = await fetchWithTestAuth(
      "/api/import",
      jsonRequest("POST", {
        version: 1,
        mode: "replace",
        topics: [{ subject: "Physics", name: "Optics" }],
        logs: manyLogs,
      }),
      { token },
    );
    expect(replaceRes.status).toBe(200);
    expect(await replaceRes.json()).toEqual({
      importedTopics: 1,
      importedLogs: 28,
      skippedTopics: 0,
      mode: "replace",
    });

    const topicsAfterReplace = (
      (await (
        await fetchWithTestAuth("/api/topics", undefined, { token })
      ).json()) as { topics: TopicWithStats[] }
    ).topics;
    expect(topicsAfterReplace.map((t) => `${t.subject}:${t.name}:${t.totalLogs}`)).toEqual([
      "Physics:Optics:28",
    ]);

    // Invalid payloads (even with mode: "replace") must return 400 and leave Physics:Optics intact.
    // Keep <= 5 imports per userId so IMPORT_RATE_LIMITER (5/60s) is not triggered here.
    const chunkInvalidPayloads: unknown[] = [
      "{not-valid-json",
      { version: 2, mode: "replace", topics: [], logs: [] },
      { version: 1, mode: "upsert", topics: [], logs: [] },
    ];
    for (const badBody of chunkInvalidPayloads) {
      const badRes = await fetchWithTestAuth(
        "/api/import",
        jsonRequest("POST", badBody),
        { token },
      );
      expect(badRes.status).toBe(400);
    }

    // Confirm existing data is preserved untouched after rejected replace attempts
    const preserved = (
      (await (
        await fetchWithTestAuth("/api/topics", undefined, { token })
      ).json()) as { topics: TopicWithStats[] }
    ).topics;
    expect(preserved.map((t) => `${t.subject}:${t.name}:${t.totalLogs}`)).toEqual([
      "Physics:Optics:28",
    ]);

    // Test remaining 5 semantic validation rejections on a dedicated userId
    const valToken = await signTestToken({ sub: "step6-val-user", signInProvider: "password" });
    await fetchWithTestAuth(
      "/api/topics",
      jsonRequest("POST", { subject: "CS", name: "Existing" }),
      { token: valToken },
    );

    const tooManyTopics = Array.from({ length: MAX_IMPORT_TOPICS + 1 }, (_, i) => ({
      subject: "Bulk",
      name: `Topic ${i}`,
    }));
    const semanticInvalidPayloads: unknown[] = [
      {
        version: 1,
        mode: "replace",
        topics: [
          { subject: "CS", name: "Trees" },
          { subject: "cs", name: "trees" },
        ],
        logs: [],
      },
      {
        version: 1,
        mode: "replace",
        topics: [{ subject: "CS", name: "Trees" }],
        logs: [
          {
            subject: "CS",
            topicName: "Missing Topic",
            studiedOn: "2026-05-01",
            type: "study",
            minutes: 30,
          },
        ],
      },
      {
        version: 1,
        mode: "replace",
        topics: [{ subject: "CS", name: "Trees" }],
        logs: [
          {
            subject: "CS",
            topicName: "Trees",
            studiedOn: "2026-02-30",
            type: "study",
            minutes: 30,
          },
        ],
      },
      {
        version: 1,
        mode: "replace",
        topics: [{ subject: "CS", name: "Trees" }],
        logs: [
          {
            subject: "CS",
            topicName: "Trees",
            studiedOn: "2026-05-01",
            type: "study",
            minutes: 0,
          },
        ],
      },
      { version: 1, mode: "replace", topics: tooManyTopics, logs: [] },
    ];

    for (const badBody of semanticInvalidPayloads) {
      const badRes = await fetchWithTestAuth(
        "/api/import",
        jsonRequest("POST", badBody),
        { token: valToken },
      );
      expect(badRes.status).toBe(400);
    }

    const valPreserved = (
      (await (
        await fetchWithTestAuth("/api/topics", undefined, { token: valToken })
      ).json()) as { topics: TopicWithStats[] }
    ).topics;
    expect(valPreserved.map((t) => `${t.subject}:${t.name}`)).toEqual(["CS:Existing"]);
  });

  it("exports CSV with headers, formula injection neutralization, RFC 4180 escaping, and 400 on invalid format", async () => {
    const token = await signTestToken({ sub: "step6-csv-user", signInProvider: "password" });

    // Unit check for tab/leading-space formula triggers as well as DB-backed trimmed triggers
    expect(escapeCsvCell("\t=1+1")).toBe(`"'\t=1+1"`);
    expect(escapeCsvCell("  =1+1")).toBe(`"'  =1+1"`);

    const dangerousCases = [
      { subject: "=SUM(A1:A2)", name: '+cmd|\' /C calc\'!A0', studiedOn: "2026-05-06" },
      { subject: "-1+1", name: "@SUM(1+1)", studiedOn: "2026-05-05" },
      { subject: 'Math, "Advanced"', name: "Integration", studiedOn: "2026-05-04" },
    ];

    for (const entry of dangerousCases) {
      const tRes = await fetchWithTestAuth(
        "/api/topics",
        jsonRequest("POST", { subject: entry.subject, name: entry.name }),
        { token },
      );
      expect(tRes.status).toBe(201);
      const { topic } = (await tRes.json()) as { topic: Topic };

      const lRes = await fetchWithTestAuth(
        "/api/logs",
        jsonRequest("POST", {
          topicId: topic.id,
          studiedOn: entry.studiedOn,
          type: "study",
          minutes: 30,
        }),
        { token },
      );
      expect(lRes.status).toBe(201);
    }

    const csvRes = await fetchWithTestAuth("/api/export?format=csv", undefined, { token });
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(csvRes.headers.get("Content-Disposition")).toBe(
      'attachment; filename="studytrack-export.csv"',
    );
    expect(csvRes.headers.get("X-Content-Type-Options")).toBe("nosniff");

    const csvText = await csvRes.text();
    const lines = csvText.trimEnd().split("\r\n");
    expect(lines[0]).toBe("subject,topic,studied_on,type,minutes");
    expect(lines[1]).toBe(`"'=SUM(A1:A2)","'+cmd|' /C calc'!A0",2026-05-06,study,30`);
    expect(lines[2]).toBe(`"'-1+1","'@SUM(1+1)",2026-05-05,study,30`);
    expect(lines[3]).toBe(`"Math, ""Advanced""",Integration,2026-05-04,study,30`);

    const badFormatRes = await fetchWithTestAuth("/api/export?format=xml", undefined, { token });
    expect(badFormatRes.status).toBe(400);
  });

  it("enforces 1 MB payload limit (413) and IMPORT_RATE_LIMITER 5 req / 60s (429)", async () => {
    const token = await signTestToken({ sub: "step6-ratelimit-user", signInProvider: "password" });

    // >1 MB payload -> 413 (counts as request #1 against rate limiter)
    const oversizeBody = JSON.stringify({
      version: 1,
      topics: [],
      logs: [],
      pad: "x".repeat(MAX_IMPORT_BODY_BYTES + 128),
    });
    const oversizeRes = await fetchWithTestAuth(
      "/api/import",
      jsonRequest("POST", oversizeBody),
      { token },
    );
    expect(oversizeRes.status).toBe(413);

    // Remaining 4 requests within the 5/60s quota succeed (200), 6th hits 429 RATE_LIMITED
    const validEmptyPayload = { version: 1, mode: "merge", topics: [], logs: [] };
    for (let i = 0; i < 4; i++) {
      const okRes = await fetchWithTestAuth(
        "/api/import",
        jsonRequest("POST", validEmptyPayload),
        { token },
      );
      expect(okRes.status).toBe(200);
    }

    const rateLimitedRes = await fetchWithTestAuth(
      "/api/import",
      jsonRequest("POST", validEmptyPayload),
      { token },
    );
    expect(rateLimitedRes.status).toBe(429);
    expect(await rateLimitedRes.json()).toEqual({
      error: "Rate limit exceeded. Please try again shortly.",
      code: "RATE_LIMITED",
    });
  });
});
