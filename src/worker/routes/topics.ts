import { Hono } from "hono";
import type { Topic, TopicWithStats } from "../../shared/types";
import {
  MAX_STANDARD_BODY_BYTES,
  validatePositiveId,
  validateSubject,
  validateTopicName,
} from "../../shared/validation";
import { ensureUserRow, execute, queryAll, queryFirst } from "../lib/db";
import type { AppEnv } from "../middleware/auth";

interface TopicWithStatsRow {
  id: number;
  subject: string;
  name: string;
  totalLogs: number;
  totalMinutes: number;
  lastStudiedOn: string | null;
}

const topicsRoutes = new Hono<AppEnv>();

async function readJsonObjectBody(
  request: Request,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: 400 | 413; error: string }> {
  const contentLengthHeader = request.headers.get("Content-Length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_STANDARD_BODY_BYTES) {
      return { ok: false, status: 413, error: "Payload too large" };
    }
  }

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_STANDARD_BODY_BYTES) {
    return { ok: false, status: 413, error: "Payload too large" };
  }

  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: "Request body must be a JSON object." };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON body." };
  }
}

topicsRoutes.get("/", async (c) => {
  const { userId } = c.get("auth");
  const subjectQuery = c.req.query("subject");

  let sql = `
    SELECT
      t.id AS id,
      t.subject AS subject,
      t.name AS name,
      COUNT(l.id) AS totalLogs,
      COALESCE(SUM(l.minutes), 0) AS totalMinutes,
      MAX(l.studied_on) AS lastStudiedOn
    FROM topics t
    LEFT JOIN study_logs l ON l.topic_id = t.id
    WHERE t.user_id = ?
  `;
  const params: unknown[] = [userId];

  if (subjectQuery !== undefined && subjectQuery.trim().length > 0) {
    const subjectCheck = validateSubject(subjectQuery);
    if (!subjectCheck.ok) {
      return c.json({ error: subjectCheck.error }, 400);
    }
    sql += " AND LOWER(t.subject) = LOWER(?)";
    params.push(subjectCheck.value);
  }

  sql += `
    GROUP BY t.id, t.subject, t.name
    ORDER BY t.subject ASC, t.name ASC, t.id ASC
  `;

  const rows = await queryAll<TopicWithStatsRow>(c.env.DB, sql, params);
  const topics: TopicWithStats[] = rows.map((row) => ({
    id: Number(row.id),
    subject: row.subject,
    name: row.name,
    totalLogs: Number(row.totalLogs ?? 0),
    totalMinutes: Number(row.totalMinutes ?? 0),
    lastStudiedOn: row.lastStudiedOn ?? null,
  }));

  return c.json({ topics });
});

topicsRoutes.post("/", async (c) => {
  const parsed = await readJsonObjectBody(c.req.raw);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, parsed.status);
  }

  const subjectResult = validateSubject(parsed.data.subject);
  if (!subjectResult.ok) {
    return c.json({ error: subjectResult.error }, 400);
  }

  const nameResult = validateTopicName(parsed.data.name, "Topic name");
  if (!nameResult.ok) {
    return c.json({ error: nameResult.error }, 400);
  }

  const { userId, isGuest } = c.get("auth");
  await ensureUserRow(c.env.DB, userId, isGuest);

  const duplicate = await queryFirst<{ id: number }>(
    c.env.DB,
    `SELECT id FROM topics
     WHERE user_id = ? AND LOWER(subject) = LOWER(?) AND LOWER(name) = LOWER(?)
     LIMIT 1`,
    [userId, subjectResult.value, nameResult.value],
  );

  if (duplicate) {
    return c.json(
      { error: "A topic with this subject and name already exists.", code: "DUPLICATE_TOPIC" },
      409,
    );
  }

  const created = await queryFirst<Topic>(
    c.env.DB,
    `INSERT INTO topics (user_id, subject, name)
     VALUES (?, ?, ?)
     RETURNING id, subject, name`,
    [userId, subjectResult.value, nameResult.value],
  );

  if (!created) {
    return c.json({ error: "Failed to create topic." }, 500);
  }

  return c.json(
    {
      topic: {
        id: Number(created.id),
        subject: created.subject,
        name: created.name,
      },
    },
    201,
  );
});

topicsRoutes.put("/:id", async (c) => {
  const idResult = validatePositiveId(c.req.param("id"), "topicId");
  if (!idResult.ok) {
    return c.json({ error: idResult.error }, 400);
  }

  const parsed = await readJsonObjectBody(c.req.raw);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, parsed.status);
  }

  const subjectResult = validateSubject(parsed.data.subject);
  if (!subjectResult.ok) {
    return c.json({ error: subjectResult.error }, 400);
  }

  const nameResult = validateTopicName(parsed.data.name, "Topic name");
  if (!nameResult.ok) {
    return c.json({ error: nameResult.error }, 400);
  }

  const { userId } = c.get("auth");
  const topicId = idResult.value;

  const existing = await queryFirst<{ id: number }>(
    c.env.DB,
    "SELECT id FROM topics WHERE id = ? AND user_id = ? LIMIT 1",
    [topicId, userId],
  );

  if (!existing) {
    return c.json({ error: "Topic not found." }, 404);
  }

  const duplicate = await queryFirst<{ id: number }>(
    c.env.DB,
    `SELECT id FROM topics
     WHERE user_id = ? AND LOWER(subject) = LOWER(?) AND LOWER(name) = LOWER(?) AND id != ?
     LIMIT 1`,
    [userId, subjectResult.value, nameResult.value, topicId],
  );

  if (duplicate) {
    return c.json(
      { error: "A topic with this subject and name already exists.", code: "DUPLICATE_TOPIC" },
      409,
    );
  }

  const updated = await queryFirst<Topic>(
    c.env.DB,
    `UPDATE topics
     SET subject = ?, name = ?
     WHERE id = ? AND user_id = ?
     RETURNING id, subject, name`,
    [subjectResult.value, nameResult.value, topicId, userId],
  );

  if (!updated) {
    return c.json({ error: "Topic not found." }, 404);
  }

  return c.json({
    topic: {
      id: Number(updated.id),
      subject: updated.subject,
      name: updated.name,
    },
  });
});

topicsRoutes.delete("/:id", async (c) => {
  const idResult = validatePositiveId(c.req.param("id"), "topicId");
  if (!idResult.ok) {
    return c.json({ error: idResult.error }, 400);
  }

  const { userId } = c.get("auth");
  const topicId = idResult.value;

  const result = await execute(
    c.env.DB,
    "DELETE FROM topics WHERE id = ? AND user_id = ?",
    [topicId, userId],
  );

  if ((result.meta.changes ?? 0) === 0) {
    return c.json({ error: "Topic not found." }, 404);
  }

  return c.json({ deleted: true, id: topicId });
});

export default topicsRoutes;
