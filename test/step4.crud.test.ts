import { env } from "cloudflare:workers";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getTodayInKolkata } from "../src/shared/date";
import type { StudyLogWithTopic, Topic, TopicWithStats } from "../src/shared/types";
import { MAX_STANDARD_BODY_BYTES } from "../src/shared/validation";
import { fetchWithTestAuth, signTestToken } from "./helpers/auth";

const TEST_USER_IDS = ["crud-user-a", "crud-user-b"];

async function cleanupCrudUsers() {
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
  await cleanupCrudUsers();
});

afterAll(async () => {
  await cleanupCrudUsers();
});

describe("Step 4: Topics & Study Logs CRUD, Validation & Isolation", () => {
  it("handles Topics CRUD, ensureUserRow without /api/session, stats, uniqueness, validation & cascade delete", async () => {
    const token = await signTestToken({ sub: "crud-user-a", signInProvider: "password" });

    // POST /api/topics works before POST /api/session (ensureUserRow prevents FK 500)
    const createRes1 = await fetchWithTestAuth(
      "/api/topics",
      jsonRequest("POST", { subject: "  Systems  ", name: "  Virtual Memory  " }),
      { token },
    );
    expect(createRes1.status).toBe(201);
    const { topic: topic1 } = (await createRes1.json()) as { topic: Topic };
    expect(topic1.subject).toBe("Systems");
    expect(topic1.name).toBe("Virtual Memory");

    const createRes2 = await fetchWithTestAuth(
      "/api/topics",
      jsonRequest("POST", { subject: "Algorithms", name: "DP" }),
      { token },
    );
    expect(createRes2.status).toBe(201);
    const { topic: topic2 } = (await createRes2.json()) as { topic: Topic };

    const createRes3 = await fetchWithTestAuth(
      "/api/topics",
      jsonRequest("POST", { subject: "Algorithms", name: "BFS" }),
      { token },
    );
    expect(createRes3.status).toBe(201);

    // Case-insensitive duplicate rejected with 409
    const dupRes = await fetchWithTestAuth(
      "/api/topics",
      jsonRequest("POST", { subject: "algorithms", name: "dp" }),
      { token },
    );
    expect(dupRes.status).toBe(409);

    // Invalid topic inputs -> 400
    const invalidPayloads = [
      { subject: "", name: "Valid" },
      { subject: "Valid", name: "   " },
      { subject: "a".repeat(81), name: "Valid" },
      { subject: "Valid", name: "b".repeat(121) },
      { subject: "Math\nSub", name: "Valid" },
      { subject: "Math", name: "Name\rBad" },
      { subject: "Math", name: "Name\0Null" },
    ];
    for (const payload of invalidPayloads) {
      const badRes = await fetchWithTestAuth("/api/topics", jsonRequest("POST", payload), {
        token,
      });
      expect(badRes.status).toBe(400);
    }

    // >16 KB body -> 413
    const oversizeRes = await fetchWithTestAuth(
      "/api/topics",
      jsonRequest("POST", {
        subject: "Algorithms",
        name: "Graphs",
        pad: "x".repeat(MAX_STANDARD_BODY_BYTES + 64),
      }),
      { token },
    );
    expect(oversizeRes.status).toBe(413);

    // Log sessions against topic2 to verify TopicWithStats aggregation
    await fetchWithTestAuth(
      "/api/logs",
      jsonRequest("POST", {
        topicId: topic2.id,
        studiedOn: "2026-05-01",
        type: "study",
        minutes: 40,
      }),
      { token },
    );
    await fetchWithTestAuth(
      "/api/logs",
      jsonRequest("POST", {
        topicId: topic2.id,
        studiedOn: "2026-05-03",
        type: "revision",
        minutes: 25,
      }),
      { token },
    );

    // GET /api/topics orders by subject ASC, name ASC, id ASC and aggregates stats
    const listRes = await fetchWithTestAuth("/api/topics", undefined, { token });
    expect(listRes.status).toBe(200);
    const { topics } = (await listRes.json()) as { topics: TopicWithStats[] };
    expect(topics.map((t) => `${t.subject}:${t.name}`)).toEqual([
      "Algorithms:BFS",
      "Algorithms:DP",
      "Systems:Virtual Memory",
    ]);
    const dpStats = topics.find((t) => t.id === topic2.id)!;
    expect(dpStats.totalLogs).toBe(2);
    expect(dpStats.totalMinutes).toBe(65);
    expect(dpStats.lastStudiedOn).toBe("2026-05-03");

    // GET /api/topics?subject= filter
    const filteredRes = await fetchWithTestAuth("/api/topics?subject=algorithms", undefined, {
      token,
    });
    expect(filteredRes.status).toBe(200);
    const filteredBody = (await filteredRes.json()) as { topics: TopicWithStats[] };
    expect(filteredBody.topics.length).toBe(2);

    // PUT /api/topics/:id allows case-only self-rename
    const selfRenameRes = await fetchWithTestAuth(
      `/api/topics/${topic2.id}`,
      jsonRequest("PUT", { subject: "algorithms", name: "dp" }),
      { token },
    );
    expect(selfRenameRes.status).toBe(200);
    const selfRenamed = (await selfRenameRes.json()) as { topic: Topic };
    expect(selfRenamed.topic).toEqual({ id: topic2.id, subject: "algorithms", name: "dp" });

    // PUT /api/topics/:id rejects collision with another topic (Algorithms:BFS)
    const collideRes = await fetchWithTestAuth(
      `/api/topics/${topic2.id}`,
      jsonRequest("PUT", { subject: "Algorithms", name: "bfs" }),
      { token },
    );
    expect(collideRes.status).toBe(409);

    // PUT /api/topics/:id rejects invalid id or fields
    const badIdPut = await fetchWithTestAuth(
      "/api/topics/abc",
      jsonRequest("PUT", { subject: "A", name: "B" }),
      { token },
    );
    expect(badIdPut.status).toBe(400);

    const badBodyPut = await fetchWithTestAuth(
      `/api/topics/${topic2.id}`,
      jsonRequest("PUT", { subject: "A\nB", name: "B" }),
      { token },
    );
    expect(badBodyPut.status).toBe(400);

    // DELETE /api/topics/:id deletes topic and cascades study_logs
    const delRes = await fetchWithTestAuth(`/api/topics/${topic2.id}`, { method: "DELETE" }, { token });
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ deleted: true, id: topic2.id });

    const orphanLogs = await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM study_logs WHERE topic_id = ?",
    )
      .bind(topic2.id)
      .first<{ count: number }>();
    expect(orphanLogs?.count).toBe(0);
  });

  it("handles Study Logs CRUD, default IST date, filters, pagination & validation", async () => {
    const token = await signTestToken({ sub: "crud-user-a", signInProvider: "google.com" });

    const topicResA = await fetchWithTestAuth(
      "/api/topics",
      jsonRequest("POST", { subject: "Math", name: "Calculus" }),
      { token },
    );
    const { topic: topicA } = (await topicResA.json()) as { topic: Topic };

    const topicResB = await fetchWithTestAuth(
      "/api/topics",
      jsonRequest("POST", { subject: "Math", name: "Probability" }),
      { token },
    );
    const { topic: topicB } = (await topicResB.json()) as { topic: Topic };

    // POST /api/logs defaults studiedOn to getTodayInKolkata()
    const defaultDateRes = await fetchWithTestAuth(
      "/api/logs",
      jsonRequest("POST", { topicId: topicA.id, type: "study", minutes: 50 }),
      { token },
    );
    expect(defaultDateRes.status).toBe(201);
    const { log: logToday } = (await defaultDateRes.json()) as { log: StudyLogWithTopic };
    expect(logToday.studiedOn).toBe(getTodayInKolkata());
    expect(logToday.subject).toBe("Math");
    expect(logToday.topicName).toBe("Calculus");

    // Create dated logs for ordering & filter checks
    const log1Res = await fetchWithTestAuth(
      "/api/logs",
      jsonRequest("POST", {
        topicId: topicA.id,
        studiedOn: "2026-05-01",
        type: "study",
        minutes: 30,
      }),
      { token },
    );
    const { log: log1 } = (await log1Res.json()) as { log: StudyLogWithTopic };

    const log2Res = await fetchWithTestAuth(
      "/api/logs",
      jsonRequest("POST", {
        topicId: topicB.id,
        studiedOn: "2026-05-02",
        type: "revision",
        minutes: 20,
      }),
      { token },
    );
    const { log: log2 } = (await log2Res.json()) as { log: StudyLogWithTopic };

    const log3Res = await fetchWithTestAuth(
      "/api/logs",
      jsonRequest("POST", {
        topicId: topicA.id,
        studiedOn: "2026-05-02",
        type: "study",
        minutes: 45,
      }),
      { token },
    );
    const { log: log3 } = (await log3Res.json()) as { log: StudyLogWithTopic };

    // Invalid log payloads -> 400
    const invalidLogPayloads = [
      { topicId: topicA.id, studiedOn: "2026-02-30", type: "study", minutes: 30 },
      { topicId: topicA.id, studiedOn: "1999-01-01", type: "study", minutes: 30 },
      { topicId: topicA.id, studiedOn: "not-a-date", type: "study", minutes: 30 },
      { topicId: topicA.id, studiedOn: "2026-05-02", type: "quiz", minutes: 30 },
      { topicId: topicA.id, studiedOn: "2026-05-02", type: "study", minutes: 0 },
      { topicId: topicA.id, studiedOn: "2026-05-02", type: "study", minutes: 1441 },
      { topicId: topicA.id, studiedOn: "2026-05-02", type: "study", minutes: 12.5 },
    ];
    for (const payload of invalidLogPayloads) {
      const badRes = await fetchWithTestAuth("/api/logs", jsonRequest("POST", payload), { token });
      expect(badRes.status).toBe(400);
    }

    // >16 KB body -> 413
    const oversizeRes = await fetchWithTestAuth(
      "/api/logs",
      jsonRequest("POST", {
        topicId: topicA.id,
        studiedOn: "2026-05-02",
        type: "study",
        minutes: 25,
        pad: "y".repeat(MAX_STANDARD_BODY_BYTES + 64),
      }),
      { token },
    );
    expect(oversizeRes.status).toBe(413);

    // Filter by ?date= and verify ORDER BY studied_on DESC, id DESC
    const byDateRes = await fetchWithTestAuth("/api/logs?date=2026-05-02", undefined, { token });
    expect(byDateRes.status).toBe(200);
    const byDate = (await byDateRes.json()) as { logs: StudyLogWithTopic[] };
    expect(byDate.logs.map((l) => l.id)).toEqual([log3.id, log2.id]);

    // Filter by ?from=&to=&topicId=&type=
    const rangeRes = await fetchWithTestAuth(
      `/api/logs?from=2026-05-01&to=2026-05-02&topicId=${topicA.id}&type=study`,
      undefined,
      { token },
    );
    expect(rangeRes.status).toBe(200);
    const rangeBody = (await rangeRes.json()) as { logs: StudyLogWithTopic[] };
    expect(rangeBody.logs.map((l) => l.id)).toEqual([log3.id, log1.id]);

    // Pagination ?limit=&offset=
    const pageRes = await fetchWithTestAuth(
      "/api/logs?from=2026-05-01&to=2026-05-02&limit=1&offset=1",
      undefined,
      { token },
    );
    expect(pageRes.status).toBe(200);
    const pageBody = (await pageRes.json()) as { logs: StudyLogWithTopic[] };
    expect(pageBody.logs.map((l) => l.id)).toEqual([log2.id]);

    // Invalid query params -> 400
    for (const badQuery of [
      "/api/logs?from=2026-05-10&to=2026-05-01",
      "/api/logs?date=2026-02-30",
      "/api/logs?limit=501",
      "/api/logs?offset=-1",
      "/api/logs?type=mock",
    ]) {
      const res = await fetchWithTestAuth(badQuery, undefined, { token });
      expect(res.status).toBe(400);
    }

    // PUT /api/logs/:id updates topicId, studiedOn, type, minutes
    const updateRes = await fetchWithTestAuth(
      `/api/logs/${log1.id}`,
      jsonRequest("PUT", {
        topicId: topicB.id,
        studiedOn: "2026-05-04",
        type: "revision",
        minutes: 35,
      }),
      { token },
    );
    expect(updateRes.status).toBe(200);
    const { log: updatedLog } = (await updateRes.json()) as { log: StudyLogWithTopic };
    expect(updatedLog).toEqual({
      id: log1.id,
      topicId: topicB.id,
      studiedOn: "2026-05-04",
      type: "revision",
      minutes: 35,
      subject: "Math",
      topicName: "Probability",
    });

    // DELETE /api/logs/:id removes log
    const delLogRes = await fetchWithTestAuth(`/api/logs/${log1.id}`, { method: "DELETE" }, { token });
    expect(delLogRes.status).toBe(200);
    expect(await delLogRes.json()).toEqual({ deleted: true, id: log1.id });

    const deletedCheck = await env.DB.prepare("SELECT COUNT(*) AS count FROM study_logs WHERE id = ?")
      .bind(log1.id)
      .first<{ count: number }>();
    expect(deletedCheck?.count).toBe(0);
  });

  it("enforces strict cross-user ownership isolation with 404 responses and zero data mutation", async () => {
    const [tokenA, tokenB] = await Promise.all([
      signTestToken({ sub: "crud-user-a", signInProvider: "anonymous" }),
      signTestToken({ sub: "crud-user-b", signInProvider: "anonymous" }),
    ]);

    // User A creates a topic + log
    const topicARes = await fetchWithTestAuth(
      "/api/topics",
      jsonRequest("POST", { subject: "Physics", name: "Quantum Mechanics" }),
      { token: tokenA },
    );
    const { topic: topicA } = (await topicARes.json()) as { topic: Topic };

    const logARes = await fetchWithTestAuth(
      "/api/logs",
      jsonRequest("POST", {
        topicId: topicA.id,
        studiedOn: "2026-05-01",
        type: "study",
        minutes: 60,
      }),
      { token: tokenA },
    );
    const { log: logA } = (await logARes.json()) as { log: StudyLogWithTopic };

    // User B creates their own topic + log for move-to-foreign-topic test
    const topicBRes = await fetchWithTestAuth(
      "/api/topics",
      jsonRequest("POST", { subject: "Chemistry", name: "Thermodynamics" }),
      { token: tokenB },
    );
    const { topic: topicB } = (await topicBRes.json()) as { topic: Topic };

    const logBRes = await fetchWithTestAuth(
      "/api/logs",
      jsonRequest("POST", {
        topicId: topicB.id,
        studiedOn: "2026-05-01",
        type: "study",
        minutes: 25,
      }),
      { token: tokenB },
    );
    const { log: logB } = (await logBRes.json()) as { log: StudyLogWithTopic };

    // User B GET /api/topics does not see User A's topic
    const listB = (await (
      await fetchWithTestAuth("/api/topics", undefined, { token: tokenB })
    ).json()) as { topics: TopicWithStats[] };
    expect(listB.topics.map((t) => t.id)).toEqual([topicB.id]);

    // User B cannot PUT or DELETE User A's topic -> 404
    const putForeignTopic = await fetchWithTestAuth(
      `/api/topics/${topicA.id}`,
      jsonRequest("PUT", { subject: "Hacked", name: "Hacked" }),
      { token: tokenB },
    );
    expect(putForeignTopic.status).toBe(404);

    const delForeignTopic = await fetchWithTestAuth(
      `/api/topics/${topicA.id}`,
      { method: "DELETE" },
      { token: tokenB },
    );
    expect(delForeignTopic.status).toBe(404);

    // User B cannot query logs by User A's topicId -> 404
    const getForeignTopicLogs = await fetchWithTestAuth(
      `/api/logs?topicId=${topicA.id}`,
      undefined,
      { token: tokenB },
    );
    expect(getForeignTopicLogs.status).toBe(404);

    // User B cannot POST a log onto User A's topicId -> 404
    const postLogOnForeignTopic = await fetchWithTestAuth(
      "/api/logs",
      jsonRequest("POST", {
        topicId: topicA.id,
        studiedOn: "2026-05-02",
        type: "revision",
        minutes: 15,
      }),
      { token: tokenB },
    );
    expect(postLogOnForeignTopic.status).toBe(404);

    // User B cannot PUT or DELETE User A's log -> 404
    const putForeignLog = await fetchWithTestAuth(
      `/api/logs/${logA.id}`,
      jsonRequest("PUT", {
        topicId: topicB.id,
        studiedOn: "2026-05-02",
        type: "revision",
        minutes: 10,
      }),
      { token: tokenB },
    );
    expect(putForeignLog.status).toBe(404);

    // User B cannot move User B's own log onto User A's topicId -> 404
    const moveOwnLogToForeignTopic = await fetchWithTestAuth(
      `/api/logs/${logB.id}`,
      jsonRequest("PUT", {
        topicId: topicA.id,
        studiedOn: "2026-05-02",
        type: "revision",
        minutes: 25,
      }),
      { token: tokenB },
    );
    expect(moveOwnLogToForeignTopic.status).toBe(404);

    const delForeignLog = await fetchWithTestAuth(
      `/api/logs/${logA.id}`,
      { method: "DELETE" },
      { token: tokenB },
    );
    expect(delForeignLog.status).toBe(404);

    // Verify User A's topic and log remain completely untouched in D1
    const dbTopicA = await env.DB.prepare(
      "SELECT id, subject, name FROM topics WHERE id = ? AND user_id = ?",
    )
      .bind(topicA.id, "crud-user-a")
      .first<{ id: number; subject: string; name: string }>();
    expect(dbTopicA).toEqual({
      id: topicA.id,
      subject: "Physics",
      name: "Quantum Mechanics",
    });

    const dbLogA = await env.DB.prepare(
      "SELECT id, topic_id, studied_on, type, minutes FROM study_logs WHERE id = ?",
    )
      .bind(logA.id)
      .first<{
        id: number;
        topic_id: number;
        studied_on: string;
        type: string;
        minutes: number;
      }>();
    expect(dbLogA).toEqual({
      id: logA.id,
      topic_id: topicA.id,
      studied_on: "2026-05-01",
      type: "study",
      minutes: 60,
    });
  });
});
