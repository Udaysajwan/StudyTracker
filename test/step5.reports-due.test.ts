import { env } from "cloudflare:workers";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getMondayWeekStart, getTodayInKolkata, getWeekEnd } from "../src/shared/date";
import { computeDueResponse, computeDueTopicItem } from "../src/shared/spacedRepetition";
import type { DueResponse, ReportsResponse, Topic } from "../src/shared/types";
import { fetchWithTestAuth, signTestToken } from "./helpers/auth";

const TEST_USER_IDS = ["step5-user-a", "step5-user-b", "step5-empty-user"];

async function cleanupStep5Users() {
  for (const id of TEST_USER_IDS) {
    await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id).run();
  }
}

function jsonRequest(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

async function createTopicAndLogs(
  token: string,
  subject: string,
  name: string,
  logs: Array<{ studiedOn: string; type: "study" | "revision"; minutes: number }>,
): Promise<number> {
  const topicRes = await fetchWithTestAuth(
    "/api/topics",
    jsonRequest("POST", { subject, name }),
    { token },
  );
  expect(topicRes.status).toBe(201);
  const { topic } = (await topicRes.json()) as { topic: Topic };

  for (const log of logs) {
    const logRes = await fetchWithTestAuth(
      "/api/logs",
      jsonRequest("POST", { topicId: topic.id, ...log }),
      { token },
    );
    expect(logRes.status).toBe(201);
  }

  return topic.id;
}

beforeEach(async () => {
  await cleanupStep5Users();
});

afterAll(async () => {
  await cleanupStep5Users();
});

describe("Step 5: Spaced Repetition Engine & GET /api/due", () => {
  it("progresses 1 -> 3 -> 7 -> 21 -> 21 from actual revision dates and ignores extra study logs", () => {
    const topic = { id: 1, subject: "Algorithms", name: "Graph Theory" };

    // First study on D0 = 2026-05-01 -> due D0 + 1 = 2026-05-02 (interval 1)
    const afterStudy = computeDueTopicItem(
      topic,
      [{ id: 1, topicId: 1, studiedOn: "2026-05-01", type: "study", minutes: 45 }],
      "2026-05-01",
    );
    expect(afterStudy).toMatchObject({
      firstStudiedOn: "2026-05-01",
      lastRevisedOn: null,
      revisionCount: 0,
      intervalDays: 1,
      nextDueOn: "2026-05-02",
      overdueDays: -1,
      status: "upcoming",
    });

    // Late revision on D0 + 2 = 2026-05-03 -> next due = 2026-05-03 + 3 = 2026-05-06 (NOT 05-02 + 3)
    // Extra 'study' log on 2026-05-04 must NOT reset interval or firstStudiedOn
    const afterRev1 = computeDueTopicItem(
      topic,
      [
        { id: 1, topicId: 1, studiedOn: "2026-05-01", type: "study", minutes: 45 },
        { id: 2, topicId: 1, studiedOn: "2026-05-03", type: "revision", minutes: 20 },
        { id: 3, topicId: 1, studiedOn: "2026-05-04", type: "study", minutes: 30 },
      ],
      "2026-05-06",
    );
    expect(afterRev1).toMatchObject({
      firstStudiedOn: "2026-05-01",
      lastRevisedOn: "2026-05-03",
      revisionCount: 1,
      intervalDays: 3,
      nextDueOn: "2026-05-06",
      overdueDays: 0,
      status: "due",
    });

    // Subsequent revisions: 7d -> 21d -> 21d -> 21d
    const revChain = [
      { id: 1, topicId: 1, studiedOn: "2026-05-01", type: "study" as const },
      { id: 2, topicId: 1, studiedOn: "2026-05-03", type: "revision" as const }, // -> +3
      { id: 3, topicId: 1, studiedOn: "2026-05-07", type: "revision" as const }, // -> +7 = 05-14
      { id: 4, topicId: 1, studiedOn: "2026-05-15", type: "revision" as const }, // -> +21 = 06-05
      { id: 5, topicId: 1, studiedOn: "2026-06-06", type: "revision" as const }, // -> +21 = 06-27
      { id: 6, topicId: 1, studiedOn: "2026-06-28", type: "revision" as const }, // -> +21 = 07-19
    ];

    expect(computeDueTopicItem(topic, revChain.slice(0, 3), "2026-05-10")).toMatchObject({
      intervalDays: 7,
      nextDueOn: "2026-05-14",
      revisionCount: 2,
    });
    expect(computeDueTopicItem(topic, revChain.slice(0, 4), "2026-05-20")).toMatchObject({
      intervalDays: 21,
      nextDueOn: "2026-06-05",
      revisionCount: 3,
    });
    expect(computeDueTopicItem(topic, revChain.slice(0, 5), "2026-06-10")).toMatchObject({
      intervalDays: 21,
      nextDueOn: "2026-06-27",
      revisionCount: 4,
    });
    expect(computeDueTopicItem(topic, revChain, "2026-07-01")).toMatchObject({
      intervalDays: 21,
      nextDueOn: "2026-07-19",
      revisionCount: 5,
    });

    // Future logs > asOf are excluded
    const asOfSnapshot = computeDueResponse(
      [topic],
      [
        { id: 1, topicId: 1, studiedOn: "2026-05-01", type: "study" },
        { id: 2, topicId: 1, studiedOn: "2026-05-10", type: "revision" },
      ],
      "2026-05-03",
    );
    expect(asOfSnapshot.due[0]).toMatchObject({
      revisionCount: 0,
      intervalDays: 1,
      nextDueOn: "2026-05-02",
      overdueDays: 1,
      status: "overdue",
    });
  });

  it("GET /api/due classifies overdue, due, upcoming (1..7 days), excludes >7d and >asOf, and sorts accurately", async () => {
    const token = await signTestToken({ sub: "step5-user-a", signInProvider: "password" });
    const asOf = "2026-05-10";

    // Overdue by 4 days: studied 05-05, interval 1 -> due 05-06 (overdueDays: 4)
    const idOverdue4 = await createTopicAndLogs(token, "Math", "Topic Overdue 4", [
      { studiedOn: "2026-05-05", type: "study", minutes: 30 },
    ]);
    // Overdue by 1 day: studied 05-08, interval 1 -> due 05-09 (overdueDays: 1)
    const idOverdue1 = await createTopicAndLogs(token, "Math", "Topic Overdue 1", [
      { studiedOn: "2026-05-08", type: "study", minutes: 30 },
    ]);
    // Due today: studied 05-09, interval 1 -> due 05-10 (overdueDays: 0)
    const idDueToday = await createTopicAndLogs(token, "Math", "Topic Due Today", [
      { studiedOn: "2026-05-09", type: "study", minutes: 30 },
    ]);
    // Upcoming in 3 days: studied 05-09, revised 05-10 (interval 3 -> due 05-13) + ignored future log on 05-12
    const idUpcoming3 = await createTopicAndLogs(token, "Math", "Topic Upcoming 3", [
      { studiedOn: "2026-05-09", type: "study", minutes: 20 },
      { studiedOn: "2026-05-10", type: "revision", minutes: 15 },
      { studiedOn: "2026-05-12", type: "revision", minutes: 15 },
    ]);
    // Upcoming in 7 days (boundary included): studied 05-08, rev1 05-09 (+3), rev2 05-10 (+7 -> 05-17)
    const idUpcoming7 = await createTopicAndLogs(token, "Math", "Topic Upcoming 7", [
      { studiedOn: "2026-05-08", type: "study", minutes: 20 },
      { studiedOn: "2026-05-09", type: "revision", minutes: 15 },
      { studiedOn: "2026-05-10", type: "revision", minutes: 15 },
    ]);
    // Upcoming in 21 days (excluded from upcoming): rev1..3 -> +21 = 05-31
    await createTopicAndLogs(token, "Math", "Topic Far Future", [
      { studiedOn: "2026-05-01", type: "study", minutes: 20 },
      { studiedOn: "2026-05-02", type: "revision", minutes: 10 },
      { studiedOn: "2026-05-05", type: "revision", minutes: 10 },
      { studiedOn: "2026-05-10", type: "revision", minutes: 10 },
    ]);

    const res = await fetchWithTestAuth(`/api/due?asOf=${asOf}`, undefined, { token });
    expect(res.status).toBe(200);
    const body = (await res.json()) as DueResponse;

    expect(body.asOf).toBe(asOf);
    expect(body.due.map((i) => ({ id: i.topicId, status: i.status, overdueDays: i.overdueDays }))).toEqual([
      { id: idOverdue4, status: "overdue", overdueDays: 4 },
      { id: idOverdue1, status: "overdue", overdueDays: 1 },
      { id: idDueToday, status: "due", overdueDays: 0 },
    ]);
    expect(body.upcoming.map((i) => ({ id: i.topicId, nextDueOn: i.nextDueOn, status: i.status }))).toEqual([
      { id: idUpcoming3, nextDueOn: "2026-05-13", status: "upcoming" },
      { id: idUpcoming7, nextDueOn: "2026-05-17", status: "upcoming" },
    ]);

    // Invalid asOf -> 400
    for (const badAsOf of ["2026-02-30", "not-a-date"]) {
      const badRes = await fetchWithTestAuth(`/api/due?asOf=${badAsOf}`, undefined, { token });
      expect(badRes.status).toBe(400);
    }
  });
});

describe("Step 5: Monday-start Week, Month, Year & Asia/Kolkata Reports", () => {
  it("handles Asia/Kolkata midnight boundary and Sunday -> Monday week transitions", async () => {
    // 2026-03-01T18:29:59Z == 2026-03-01 23:59:59 IST (Sunday)
    // 2026-03-01T18:30:00Z == 2026-03-02 00:00:00 IST (Monday)
    const beforeMidnightIst = getTodayInKolkata(new Date("2026-03-01T18:29:59.000Z"));
    const afterMidnightIst = getTodayInKolkata(new Date("2026-03-01T18:30:00.000Z"));
    expect(beforeMidnightIst).toBe("2026-03-01");
    expect(afterMidnightIst).toBe("2026-03-02");

    expect(getMondayWeekStart(beforeMidnightIst)).toBe("2026-02-23");
    expect(getWeekEnd("2026-02-23")).toBe("2026-03-01");
    expect(getMondayWeekStart(afterMidnightIst)).toBe("2026-03-02");
    expect(getWeekEnd("2026-03-02")).toBe("2026-03-08");

    const token = await signTestToken({ sub: "step5-user-a", signInProvider: "google.com" });
    await createTopicAndLogs(token, "Systems", "Concurrency", [
      { studiedOn: "2025-12-31", type: "study", minutes: 50 },
      { studiedOn: "2026-02-28", type: "revision", minutes: 20 },
      { studiedOn: "2026-03-01", type: "revision", minutes: 25 },
      { studiedOn: "2026-03-02", type: "revision", minutes: 30 },
    ]);

    // Snapshot right before IST midnight (asOf = 2026-03-01 Sunday):
    // - 2026-03-02 log excluded (> asOf)
    // - currentWeek (2026-02-23..2026-03-01) has 2 revisions (02-28 and 03-01)
    // - currentMonth (2026-03) has 1 revision (03-01), while 2026-02 has 1 revision (02-28)
    const sunRes = await fetchWithTestAuth(
      `/api/reports?asOf=${beforeMidnightIst}`,
      undefined,
      { token },
    );
    expect(sunRes.status).toBe(200);
    const sunReport = (await sunRes.json()) as ReportsResponse;
    expect(sunReport.summary).toEqual({
      currentWeekRevisions: 2,
      currentMonthRevisions: 1,
      currentYearRevisions: 2,
      totalRevisions: 2,
      totalMinutes: 95,
      studyMinutes: 50,
      revisionMinutes: 45,
    });

    // Snapshot right after IST midnight (asOf = 2026-03-02 Monday):
    // - currentWeek (2026-03-02..2026-03-08) has 1 revision (03-02)
    // - previous week (2026-02-23..2026-03-01) has 2 revisions (02-28, 03-01)
    // - currentMonth (2026-03) has 2 revisions (03-01, 03-02)
    const monRes = await fetchWithTestAuth(
      `/api/reports?asOf=${afterMidnightIst}`,
      undefined,
      { token },
    );
    expect(monRes.status).toBe(200);
    const monReport = (await monRes.json()) as ReportsResponse;
    expect(monReport.summary).toEqual({
      currentWeekRevisions: 1,
      currentMonthRevisions: 2,
      currentYearRevisions: 3,
      totalRevisions: 3,
      totalMinutes: 125,
      studyMinutes: 50,
      revisionMinutes: 75,
    });
    expect(monReport.weekly.length).toBe(12);
    expect(monReport.monthly.length).toBe(12);
    expect(monReport.weekly[10]).toMatchObject({
      weekStart: "2026-02-23",
      weekEnd: "2026-03-01",
      revisions: 2,
      studies: 0,
      minutes: 45,
    });
    expect(monReport.weekly[11]).toMatchObject({
      weekStart: "2026-03-02",
      weekEnd: "2026-03-08",
      revisions: 1,
      studies: 0,
      minutes: 30,
    });
  });

  it("computes contiguous yearly series, empty [asOfYear] fallback, invalid asOf 400, and cross-user isolation", async () => {
    const [tokenA, tokenB, tokenEmpty] = await Promise.all([
      signTestToken({ sub: "step5-user-a", signInProvider: "password" }),
      signTestToken({ sub: "step5-user-b", signInProvider: "password" }),
      signTestToken({ sub: "step5-empty-user", signInProvider: "anonymous" }),
    ]);

    // User A has logs in 2024 and 2026 (gap in 2025) plus a future log in 2027
    await createTopicAndLogs(tokenA, "CS", "Compilers", [
      { studiedOn: "2024-12-31", type: "study", minutes: 40 },
      { studiedOn: "2026-01-01", type: "revision", minutes: 20 },
      { studiedOn: "2027-01-01", type: "revision", minutes: 99 },
    ]);

    const repA = (await (
      await fetchWithTestAuth("/api/reports?asOf=2026-01-01", undefined, { token: tokenA })
    ).json()) as ReportsResponse;

    expect(repA.yearly).toEqual([
      { year: "2024", revisions: 0, studies: 1, minutes: 40 },
      { year: "2025", revisions: 0, studies: 0, minutes: 0 },
      { year: "2026", revisions: 1, studies: 0, minutes: 20 },
    ]);
    expect(repA.summary.currentYearRevisions).toBe(1);
    expect(repA.summary.totalMinutes).toBe(60);

    // Monthly boundary: 2025-12 vs 2026-01
    expect(repA.monthly[10]).toMatchObject({ month: "2025-12", revisions: 0, studies: 0, minutes: 0 });
    expect(repA.monthly[11]).toMatchObject({ month: "2026-01", revisions: 1, studies: 0, minutes: 20 });

    // Empty user returns [asOfYear]
    const repEmpty = (await (
      await fetchWithTestAuth("/api/reports?asOf=2026-05-10", undefined, { token: tokenEmpty })
    ).json()) as ReportsResponse;
    expect(repEmpty.yearly).toEqual([{ year: "2026", revisions: 0, studies: 0, minutes: 0 }]);
    expect(repEmpty.summary.totalMinutes).toBe(0);

    // User B does not see User A's logs in /api/due or /api/reports
    const dueB = (await (
      await fetchWithTestAuth("/api/due?asOf=2026-01-01", undefined, { token: tokenB })
    ).json()) as DueResponse;
    expect(dueB.due).toEqual([]);
    expect(dueB.upcoming).toEqual([]);

    const repB = (await (
      await fetchWithTestAuth("/api/reports?asOf=2026-01-01", undefined, { token: tokenB })
    ).json()) as ReportsResponse;
    expect(repB.summary.totalRevisions).toBe(0);
    expect(repB.summary.totalMinutes).toBe(0);

    // Invalid asOf -> 400
    const badRes = await fetchWithTestAuth("/api/reports?asOf=2026-02-30", undefined, {
      token: tokenA,
    });
    expect(badRes.status).toBe(400);
  });
});
