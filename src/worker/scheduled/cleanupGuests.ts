export interface CleanupGuestsResult {
  deletedUsers: number;
  cutoffReference: string;
}

export async function cleanupExpiredGuests(
  db: D1Database,
  scheduledTimeMs: number,
): Promise<CleanupGuestsResult> {
  const cutoffReference = new Date(scheduledTimeMs).toISOString();
  const result = await db
    .prepare(
      "DELETE FROM users WHERE is_guest = 1 AND datetime(created_at) < datetime(?, '-24 hours')",
    )
    .bind(cutoffReference)
    .run();

  return {
    deletedUsers: Number(result.meta.changes ?? 0),
    cutoffReference,
  };
}

export const handleScheduled: ExportedHandlerScheduledHandler<Env> = async (
  controller,
  env,
  _ctx,
) => {
  const { deletedUsers, cutoffReference } = await cleanupExpiredGuests(
    env.DB,
    controller.scheduledTime,
  );

  console.log(
    JSON.stringify({
      event: "cron.cleanup_guests",
      cron: controller.cron,
      scheduledAt: cutoffReference,
      deletedUsers,
    }),
  );
};
