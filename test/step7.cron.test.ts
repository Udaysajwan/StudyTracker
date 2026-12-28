import {
  createExecutionContext,
  createScheduledController,
  waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import worker from "../src/worker/index";
import { cleanupExpiredGuests } from "../src/worker/scheduled/cleanupGuests";

const CRON_TEST_USERS = [
  "cron-guest-expired",
  "cron-guest-fresh",
  "cron-regular-old",
  "cron-boundary-exact",
  "cron-boundary-over",
];

async function cleanupCronUsers() {
  for (const id of CRON_TEST_USERS) {
    await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id).run();
  }
}

async function seedUserWithTopicAndLog(
  userId: string,
  isGuest: 0 | 1,
  createdAt: string,
): Promise<{ topicId: number; logId: number }> {
  await env.DB.prepare("INSERT INTO users (id, is_guest, created_at) VALUES (?, ?, ?)")
    .bind(userId, isGuest, createdAt)
    .run();

  const topicRes = await env.DB.prepare(
    "INSERT INTO topics (user_id, subject, name) VALUES (?, ?, ?) RETURNING id",
  )
    .bind(userId, "Algorithms", `Topic for ${userId}`)
    .first<{ id: number }>();

  const topicId = Number(topicRes!.id);

  const logRes = await env.DB.prepare(
    "INSERT INTO study_logs (topic_id, studied_on, type, minutes) VALUES (?, '2026-05-14', 'study', 30) RETURNING id",
  )
    .bind(topicId)
    .first<{ id: number }>();

  return { topicId, logId: Number(logRes!.id) };
}

beforeEach(async () => {
  await cleanupCronUsers();
});

afterAll(async () => {
  await cleanupCronUsers();
});

describe("Step 7: Scheduled Cron Cleanup of Expired Guest Accounts", () => {
  it("worker.scheduled deletes >24h guests (and cascades topics/logs) while keeping <24h guests and non-guests", async () => {
    const scheduledTime = Date.UTC(2026, 4, 15, 0, 0, 0); // 2026-05-15T00:00:00.000Z

    // Guest A: 25 hours before scheduledTime -> expired, should delete + cascade
    const guestExpired = await seedUserWithTopicAndLog(
      "cron-guest-expired",
      1,
      "2026-05-13 23:00:00",
    );

    // Guest B: 23 hours 59 minutes before scheduledTime -> fresh, must remain
    const guestFresh = await seedUserWithTopicAndLog(
      "cron-guest-fresh",
      1,
      "2026-05-14 00:01:00",
    );

    // Non-guest User C: 48 hours before scheduledTime -> non-guest, must remain
    const regularOld = await seedUserWithTopicAndLog(
      "cron-regular-old",
      0,
      "2026-05-13 00:00:00",
    );

    const controller = createScheduledController({
      scheduledTime,
      cron: "0 0 * * *",
    });
    const ctx = createExecutionContext();

    await worker.scheduled(controller, env, ctx);
    await waitOnExecutionContext(ctx);

    // Guest A user, topic, and study_log are gone
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS count FROM users WHERE id = ?")
        .bind("cron-guest-expired")
        .first<{ count: number }>(),
    ).toEqual({ count: 0 });
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS count FROM topics WHERE id = ?")
        .bind(guestExpired.topicId)
        .first<{ count: number }>(),
    ).toEqual({ count: 0 });
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS count FROM study_logs WHERE id = ?")
        .bind(guestExpired.logId)
        .first<{ count: number }>(),
    ).toEqual({ count: 0 });

    // Guest B remains completely intact
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS count FROM users WHERE id = ?")
        .bind("cron-guest-fresh")
        .first<{ count: number }>(),
    ).toEqual({ count: 1 });
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS count FROM topics WHERE id = ?")
        .bind(guestFresh.topicId)
        .first<{ count: number }>(),
    ).toEqual({ count: 1 });
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS count FROM study_logs WHERE id = ?")
        .bind(guestFresh.logId)
        .first<{ count: number }>(),
    ).toEqual({ count: 1 });

    // Non-guest User C remains completely intact
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS count FROM users WHERE id = ?")
        .bind("cron-regular-old")
        .first<{ count: number }>(),
    ).toEqual({ count: 1 });
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS count FROM topics WHERE id = ?")
        .bind(regularOld.topicId)
        .first<{ count: number }>(),
    ).toEqual({ count: 1 });
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS count FROM study_logs WHERE id = ?")
        .bind(regularOld.logId)
        .first<{ count: number }>(),
    ).toEqual({ count: 1 });
  });

  it("cleanupExpiredGuests enforces strict < (scheduledTime - 24h) across midnight boundary", async () => {
    const midnightMs = Date.UTC(2026, 4, 15, 0, 0, 0);

    // Exactly 24h ago -> NOT strictly less than -24h -> kept
    await env.DB.prepare("INSERT INTO users (id, is_guest, created_at) VALUES (?, 1, ?)")
      .bind("cron-boundary-exact", "2026-05-14 00:00:00")
      .run();

    // 24h + 1s ago -> strictly less than -24h -> deleted
    await env.DB.prepare("INSERT INTO users (id, is_guest, created_at) VALUES (?, 1, ?)")
      .bind("cron-boundary-over", "2026-05-13 23:59:59")
      .run();

    const result = await cleanupExpiredGuests(env.DB, midnightMs);
    expect(result.cutoffReference).toBe("2026-05-15T00:00:00.000Z");
    expect(result.deletedUsers).toBe(1);

    expect(
      await env.DB.prepare("SELECT COUNT(*) AS count FROM users WHERE id = ?")
        .bind("cron-boundary-exact")
        .first<{ count: number }>(),
    ).toEqual({ count: 1 });
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS count FROM users WHERE id = ?")
        .bind("cron-boundary-over")
        .first<{ count: number }>(),
    ).toEqual({ count: 0 });
  });
});
