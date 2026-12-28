import { Hono } from "hono";
import { getTodayInKolkata } from "../../shared/date";
import type { LogType, StudyLog, StudyLogWithTopic } from "../../shared/types";
import {
  MAX_STANDARD_BODY_BYTES,
  validateLogType,
  validateMinutes,
  validatePositiveId,
  validateStudiedOn,
} from "../../shared/validation";
import { ensureUserRow, execute, queryAll, queryFirst } from "../lib/db";
import type { AppEnv } from "../middleware/auth";

const DEFAULT_LOGS_LIMIT = 100;
const MAX_LOGS_LIMIT = 500;

interface TopicOwnershipRow {
  id: number;
  subject: string;
  name: string;
}

interface LogRow {
  id: number;
  topicId: number;
  studiedOn: string;
  type: LogType;
  minutes: number;
  subject: string;
  topicName: string;
}

const logsRoutes = new Hono<AppEnv>();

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

function parseNonNegativeInt(
  raw: string | undefined,
  defaultValue: number,
  max: number,
  min: number,
  fieldName: string,
): { ok: true; value: number } | { ok: false; error: string } {
  if (raw === undefined || raw === "") {
    return { ok: true, value: defaultValue };
  }
  if (!/^\d+$/.test(raw)) {
    return { ok: false, error: `${fieldName} must be an integer between ${min} and ${max}.` };
  }
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num < min || num > max) {
    return { ok: false, error: `${fieldName} must be an integer between ${min} and ${max}.` };
  }
  return { ok: true, value: num };
}

logsRoutes.get("/", async (c) => {
  const { userId } = c.get("auth");

  const dateParam = c.req.query("date");
  const fromParam = c.req.query("from");
  const toParam = c.req.query("to");
  const topicIdParam = c.req.query("topicId");
  const typeParam = c.req.query("type");
  const limitParam = c.req.query("limit");
  const offsetParam = c.req.query("offset");

  const conditions: string[] = ["t.user_id = ?"];
  const params: unknown[] = [userId];

  if (dateParam !== undefined && dateParam !== "") {
    const check = validateStudiedOn(dateParam);
    if (!check.ok) {
      return c.json({ error: `Invalid date parameter: ${check.error}` }, 400);
    }
    conditions.push("l.studied_on = ?");
    params.push(check.value);
  }

  let validatedFrom: string | null = null;
  if (fromParam !== undefined && fromParam !== "") {
    const check = validateStudiedOn(fromParam);
    if (!check.ok) {
      return c.json({ error: `Invalid from parameter: ${check.error}` }, 400);
    }
    validatedFrom = check.value;
    conditions.push("l.studied_on >= ?");
    params.push(check.value);
  }

  let validatedTo: string | null = null;
  if (toParam !== undefined && toParam !== "") {
    const check = validateStudiedOn(toParam);
    if (!check.ok) {
      return c.json({ error: `Invalid to parameter: ${check.error}` }, 400);
    }
    validatedTo = check.value;
    conditions.push("l.studied_on <= ?");
    params.push(check.value);
  }

  if (validatedFrom && validatedTo && validatedFrom > validatedTo) {
    return c.json({ error: "from date cannot be later than to date." }, 400);
  }

  if (topicIdParam !== undefined && topicIdParam !== "") {
    const topicCheck = validatePositiveId(topicIdParam, "topicId");
    if (!topicCheck.ok) {
      return c.json({ error: topicCheck.error }, 400);
    }
    const ownedTopic = await queryFirst<{ id: number }>(
      c.env.DB,
      "SELECT id FROM topics WHERE id = ? AND user_id = ? LIMIT 1",
      [topicCheck.value, userId],
    );
    if (!ownedTopic) {
      return c.json({ error: "Topic not found." }, 404);
    }
    conditions.push("l.topic_id = ?");
    params.push(topicCheck.value);
  }

  if (typeParam !== undefined && typeParam !== "") {
    const typeCheck = validateLogType(typeParam);
    if (!typeCheck.ok) {
      return c.json({ error: typeCheck.error }, 400);
    }
    conditions.push("l.type = ?");
    params.push(typeCheck.value);
  }

  const limitCheck = parseNonNegativeInt(
    limitParam,
    DEFAULT_LOGS_LIMIT,
    MAX_LOGS_LIMIT,
    1,
    "limit",
  );
  if (!limitCheck.ok) {
    return c.json({ error: limitCheck.error }, 400);
  }

  const offsetCheck = parseNonNegativeInt(
    offsetParam,
    0,
    Number.MAX_SAFE_INTEGER,
    0,
    "offset",
  );
  if (!offsetCheck.ok) {
    return c.json({ error: offsetCheck.error }, 400);
  }

  const sql = `
    SELECT
      l.id AS id,
      l.topic_id AS topicId,
      l.studied_on AS studiedOn,
      l.type AS type,
      l.minutes AS minutes,
      t.subject AS subject,
      t.name AS topicName
    FROM study_logs l
    INNER JOIN topics t ON t.id = l.topic_id
    WHERE ${conditions.join(" AND ")}
    ORDER BY l.studied_on DESC, l.id DESC
    LIMIT ? OFFSET ?
  `;
  params.push(limitCheck.value, offsetCheck.value);

  const rows = await queryAll<LogRow>(c.env.DB, sql, params);
  const logs: StudyLogWithTopic[] = rows.map((row) => ({
    id: Number(row.id),
    topicId: Number(row.topicId),
    studiedOn: row.studiedOn,
    type: row.type,
    minutes: Number(row.minutes),
    subject: row.subject,
    topicName: row.topicName,
  }));

  return c.json({ logs });
});

logsRoutes.post("/", async (c) => {
  const parsed = await readJsonObjectBody(c.req.raw);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, parsed.status);
  }

  const topicIdResult = validatePositiveId(parsed.data.topicId, "topicId");
  if (!topicIdResult.ok) {
    return c.json({ error: topicIdResult.error }, 400);
  }

  let studiedOn: string;
  if (
    parsed.data.studiedOn === undefined ||
    parsed.data.studiedOn === null ||
    parsed.data.studiedOn === ""
  ) {
    studiedOn = getTodayInKolkata();
  } else {
    const studiedOnResult = validateStudiedOn(parsed.data.studiedOn);
    if (!studiedOnResult.ok) {
      return c.json({ error: studiedOnResult.error }, 400);
    }
    studiedOn = studiedOnResult.value;
  }

  const typeResult = validateLogType(parsed.data.type);
  if (!typeResult.ok) {
    return c.json({ error: typeResult.error }, 400);
  }

  const minutesResult = validateMinutes(parsed.data.minutes);
  if (!minutesResult.ok) {
    return c.json({ error: minutesResult.error }, 400);
  }

  const { userId, isGuest } = c.get("auth");
  await ensureUserRow(c.env.DB, userId, isGuest);

  const ownedTopic = await queryFirst<TopicOwnershipRow>(
    c.env.DB,
    "SELECT id, subject, name FROM topics WHERE id = ? AND user_id = ? LIMIT 1",
    [topicIdResult.value, userId],
  );

  if (!ownedTopic) {
    return c.json({ error: "Topic not found." }, 404);
  }

  const created = await queryFirst<StudyLog>(
    c.env.DB,
    `INSERT INTO study_logs (topic_id, studied_on, type, minutes)
     VALUES (?, ?, ?, ?)
     RETURNING id, topic_id AS topicId, studied_on AS studiedOn, type, minutes`,
    [ownedTopic.id, studiedOn, typeResult.value, minutesResult.value],
  );

  if (!created) {
    return c.json({ error: "Failed to create study log." }, 500);
  }

  const log: StudyLogWithTopic = {
    id: Number(created.id),
    topicId: Number(created.topicId),
    studiedOn: created.studiedOn,
    type: created.type,
    minutes: Number(created.minutes),
    subject: ownedTopic.subject,
    topicName: ownedTopic.name,
  };

  return c.json({ log }, 201);
});

logsRoutes.put("/:id", async (c) => {
  const idResult = validatePositiveId(c.req.param("id"), "logId");
  if (!idResult.ok) {
    return c.json({ error: idResult.error }, 400);
  }

  const parsed = await readJsonObjectBody(c.req.raw);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, parsed.status);
  }

  const { userId } = c.get("auth");
  const logId = idResult.value;

  const existing = await queryFirst<{ id: number; topicId: number }>(
    c.env.DB,
    `SELECT l.id AS id, l.topic_id AS topicId
     FROM study_logs l
     INNER JOIN topics t ON t.id = l.topic_id
     WHERE l.id = ? AND t.user_id = ?
     LIMIT 1`,
    [logId, userId],
  );

  if (!existing) {
    return c.json({ error: "Study log not found." }, 404);
  }

  let targetTopicId = Number(existing.topicId);
  if (parsed.data.topicId !== undefined) {
    const topicIdResult = validatePositiveId(parsed.data.topicId, "topicId");
    if (!topicIdResult.ok) {
      return c.json({ error: topicIdResult.error }, 400);
    }
    targetTopicId = topicIdResult.value;
  }

  const studiedOnResult = validateStudiedOn(parsed.data.studiedOn);
  if (!studiedOnResult.ok) {
    return c.json({ error: studiedOnResult.error }, 400);
  }

  const typeResult = validateLogType(parsed.data.type);
  if (!typeResult.ok) {
    return c.json({ error: typeResult.error }, 400);
  }

  const minutesResult = validateMinutes(parsed.data.minutes);
  if (!minutesResult.ok) {
    return c.json({ error: minutesResult.error }, 400);
  }

  const targetTopic = await queryFirst<TopicOwnershipRow>(
    c.env.DB,
    "SELECT id, subject, name FROM topics WHERE id = ? AND user_id = ? LIMIT 1",
    [targetTopicId, userId],
  );

  if (!targetTopic) {
    return c.json({ error: "Topic not found." }, 404);
  }

  const updated = await queryFirst<StudyLog>(
    c.env.DB,
    `UPDATE study_logs
     SET topic_id = ?, studied_on = ?, type = ?, minutes = ?
     WHERE id = ?
     RETURNING id, topic_id AS topicId, studied_on AS studiedOn, type, minutes`,
    [
      targetTopic.id,
      studiedOnResult.value,
      typeResult.value,
      minutesResult.value,
      logId,
    ],
  );

  if (!updated) {
    return c.json({ error: "Study log not found." }, 404);
  }

  const log: StudyLogWithTopic = {
    id: Number(updated.id),
    topicId: Number(updated.topicId),
    studiedOn: updated.studiedOn,
    type: updated.type,
    minutes: Number(updated.minutes),
    subject: targetTopic.subject,
    topicName: targetTopic.name,
  };

  return c.json({ log });
});

logsRoutes.delete("/:id", async (c) => {
  const idResult = validatePositiveId(c.req.param("id"), "logId");
  if (!idResult.ok) {
    return c.json({ error: idResult.error }, 400);
  }

  const { userId } = c.get("auth");
  const logId = idResult.value;

  const result = await execute(
    c.env.DB,
    `DELETE FROM study_logs
     WHERE id = ?
       AND topic_id IN (SELECT id FROM topics WHERE user_id = ?)`,
    [logId, userId],
  );

  if ((result.meta.changes ?? 0) === 0) {
    return c.json({ error: "Study log not found." }, 404);
  }

  return c.json({ deleted: true, id: logId });
});

export default logsRoutes;
