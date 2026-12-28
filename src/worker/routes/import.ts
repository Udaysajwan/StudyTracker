import { Hono } from "hono";
import type { LogType } from "../../shared/types";
import {
  MAX_IMPORT_BODY_BYTES,
  MAX_IMPORT_LOGS,
  MAX_IMPORT_TOPICS,
  validateLogType,
  validateMinutes,
  validateStudiedOn,
  validateSubject,
  validateTopicName,
} from "../../shared/validation";
import { chunkArray, queryAll } from "../lib/db";
import { checkImportRateLimit } from "../lib/rateLimit";
import type { AppEnv } from "../middleware/auth";

type ImportMode = "merge" | "replace";

interface ValidatedTopic {
  subject: string;
  name: string;
  key: string;
}

interface ValidatedLog {
  subject: string;
  topicName: string;
  studiedOn: string;
  type: LogType;
  minutes: number;
}

interface ExistingTopicRow {
  id: number;
  subject: string;
  name: string;
}

// Max 13 rows * 6 bound parameters = 78 <= 80 (below D1's 100-parameter limit).
const IMPORT_LOG_CHUNK_SIZE = 13;

function topicKey(subject: string, name: string): string {
  return `${subject.toLowerCase()}\0${name.toLowerCase()}`;
}

async function readBoundedTextBody(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; text: string } | { ok: false; status: 413; error: string }> {
  const contentLengthHeader = request.headers.get("Content-Length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      return { ok: false, status: 413, error: "Import payload exceeds 1 MB limit." };
    }
  }

  if (!request.body) {
    return { ok: true, text: "" };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413, error: "Import payload exceeds 1 MB limit." };
      }
      chunks.push(value);
    }
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { ok: true, text: new TextDecoder().decode(combined) };
}

const importRoutes = new Hono<AppEnv>();

importRoutes.post("/", async (c) => {
  const { userId, isGuest } = c.get("auth");

  const allowed = await checkImportRateLimit(c.env.IMPORT_RATE_LIMITER, userId);
  if (!allowed) {
    console.warn(
      JSON.stringify({
        event: "rate_limited",
        scope: "import",
        userId,
      }),
    );
    return c.json(
      {
        error: "Rate limit exceeded. Please try again shortly.",
        code: "RATE_LIMITED",
      },
      429,
    );
  }

  const bodyRead = await readBoundedTextBody(c.req.raw, MAX_IMPORT_BODY_BYTES);
  if (!bodyRead.ok) {
    return c.json({ error: bodyRead.error }, bodyRead.status);
  }

  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(bodyRead.text);
  } catch {
    return c.json({ error: "Invalid JSON import payload." }, 400);
  }

  if (
    parsedUnknown === null ||
    typeof parsedUnknown !== "object" ||
    Array.isArray(parsedUnknown)
  ) {
    return c.json({ error: "Import payload must be a JSON object." }, 400);
  }

  const payload = parsedUnknown as Record<string, unknown>;

  if (payload.version !== 1) {
    return c.json({ error: "Unsupported or missing payload version. Expected version: 1." }, 400);
  }

  let mode: ImportMode = "merge";
  if (payload.mode !== undefined) {
    if (payload.mode !== "merge" && payload.mode !== "replace") {
      return c.json({ error: 'Invalid import mode. Expected "merge" or "replace".' }, 400);
    }
    mode = payload.mode;
  }

  if (!Array.isArray(payload.topics) || !Array.isArray(payload.logs)) {
    return c.json({ error: "Import payload must contain topics and logs arrays." }, 400);
  }

  if (payload.topics.length > MAX_IMPORT_TOPICS) {
    return c.json(
      { error: `Import exceeds maximum of ${MAX_IMPORT_TOPICS} topics.` },
      400,
    );
  }

  if (payload.logs.length > MAX_IMPORT_LOGS) {
    return c.json(
      { error: `Import exceeds maximum of ${MAX_IMPORT_LOGS} logs.` },
      400,
    );
  }

  const validatedTopics: ValidatedTopic[] = [];
  const payloadTopicKeys = new Set<string>();

  for (let i = 0; i < payload.topics.length; i++) {
    const rawTopic = payload.topics[i];
    if (rawTopic === null || typeof rawTopic !== "object" || Array.isArray(rawTopic)) {
      return c.json({ error: `Invalid topic entry at index ${i}.` }, 400);
    }
    const topicObj = rawTopic as Record<string, unknown>;
    const subjectRes = validateSubject(topicObj.subject);
    if (!subjectRes.ok) {
      return c.json({ error: `Topic ${i}: ${subjectRes.error}` }, 400);
    }
    const nameRes = validateTopicName(topicObj.name, "Topic name");
    if (!nameRes.ok) {
      return c.json({ error: `Topic ${i}: ${nameRes.error}` }, 400);
    }
    const key = topicKey(subjectRes.value, nameRes.value);
    if (payloadTopicKeys.has(key)) {
      return c.json(
        {
          error: `Duplicate topic in import payload: "${subjectRes.value} — ${nameRes.value}".`,
        },
        400,
      );
    }
    payloadTopicKeys.add(key);
    validatedTopics.push({
      subject: subjectRes.value,
      name: nameRes.value,
      key,
    });
  }

  const validatedLogs: ValidatedLog[] = [];
  for (let i = 0; i < payload.logs.length; i++) {
    const rawLog = payload.logs[i];
    if (rawLog === null || typeof rawLog !== "object" || Array.isArray(rawLog)) {
      return c.json({ error: `Invalid log entry at index ${i}.` }, 400);
    }
    const logObj = rawLog as Record<string, unknown>;
    const subjectRes = validateSubject(logObj.subject);
    if (!subjectRes.ok) {
      return c.json({ error: `Log ${i}: ${subjectRes.error}` }, 400);
    }
    const topicNameRes = validateTopicName(logObj.topicName, "topicName");
    if (!topicNameRes.ok) {
      return c.json({ error: `Log ${i}: ${topicNameRes.error}` }, 400);
    }
    const studiedOnRes = validateStudiedOn(logObj.studiedOn);
    if (!studiedOnRes.ok) {
      return c.json({ error: `Log ${i}: ${studiedOnRes.error}` }, 400);
    }
    const typeRes = validateLogType(logObj.type);
    if (!typeRes.ok) {
      return c.json({ error: `Log ${i}: ${typeRes.error}` }, 400);
    }
    const minutesRes = validateMinutes(logObj.minutes);
    if (!minutesRes.ok) {
      return c.json({ error: `Log ${i}: ${minutesRes.error}` }, 400);
    }

    const key = topicKey(subjectRes.value, topicNameRes.value);
    if (!payloadTopicKeys.has(key)) {
      return c.json(
        {
          error: `Log ${i} references topic "${subjectRes.value} — ${topicNameRes.value}" which is missing from payload.topics.`,
        },
        400,
      );
    }

    validatedLogs.push({
      subject: subjectRes.value,
      topicName: topicNameRes.value,
      studiedOn: studiedOnRes.value,
      type: typeRes.value,
      minutes: minutesRes.value,
    });
  }

  let topicsToInsert = validatedTopics;
  let skippedTopics = 0;

  const canonicalTopicByKey = new Map<string, { subject: string; name: string }>();
  for (const topic of validatedTopics) {
    canonicalTopicByKey.set(topic.key, {
      subject: topic.subject,
      name: topic.name,
    });
  }

  if (mode === "merge") {
    const existingRows = await queryAll<ExistingTopicRow>(
      c.env.DB,
      "SELECT id, subject, name FROM topics WHERE user_id = ?",
      [userId],
    );
    const existingKeys = new Set<string>();
    for (const row of existingRows) {
      const k = topicKey(row.subject, row.name);
      existingKeys.add(k);
      if (canonicalTopicByKey.has(k)) {
        canonicalTopicByKey.set(k, {
          subject: row.subject,
          name: row.name,
        });
      }
    }
    topicsToInsert = validatedTopics.filter((t) => !existingKeys.has(t.key));
    skippedTopics = validatedTopics.length - topicsToInsert.length;
  }

  const statements: D1PreparedStatement[] = [
    c.env.DB
      .prepare("INSERT OR IGNORE INTO users (id, is_guest) VALUES (?, ?)")
      .bind(userId, isGuest ? 1 : 0),
  ];

  if (mode === "replace") {
    statements.push(
      c.env.DB.prepare("DELETE FROM topics WHERE user_id = ?").bind(userId),
    );
  }

  for (const topic of topicsToInsert) {
    statements.push(
      c.env.DB
        .prepare(
          `INSERT INTO topics (user_id, subject, name)
           SELECT ?, ?, ?
           WHERE NOT EXISTS (
             SELECT 1 FROM topics
             WHERE user_id = ? AND subject = ? AND name = ?
           )`,
        )
        .bind(userId, topic.subject, topic.name, userId, topic.subject, topic.name),
    );
  }

  for (const chunk of chunkArray(validatedLogs, IMPORT_LOG_CHUNK_SIZE)) {
    const placeholders = chunk
      .map(
        () =>
          `((SELECT id FROM topics WHERE user_id = ? AND subject = ? AND name = ? LIMIT 1), ?, ?, ?)`,
      )
      .join(", ");

    const params: unknown[] = [];
    for (const log of chunk) {
      const canonical = canonicalTopicByKey.get(topicKey(log.subject, log.topicName))!;
      params.push(
        userId,
        canonical.subject,
        canonical.name,
        log.studiedOn,
        log.type,
        log.minutes,
      );
    }

    statements.push(
      c.env.DB
        .prepare(
          `INSERT INTO study_logs (topic_id, studied_on, type, minutes) VALUES ${placeholders}`,
        )
        .bind(...params),
    );
  }

  await c.env.DB.batch(statements);

  return c.json({
    importedTopics: topicsToInsert.length,
    importedLogs: validatedLogs.length,
    skippedTopics,
    mode,
  });
});

export default importRoutes;
