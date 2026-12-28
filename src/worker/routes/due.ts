import { Hono } from "hono";
import { getTodayInKolkata, isValidDateString } from "../../shared/date";
import {
  computeDueResponse,
  type SpacedRepetitionLog,
  type SpacedRepetitionTopic,
} from "../../shared/spacedRepetition";
import type { LogType } from "../../shared/types";
import { queryAll } from "../lib/db";
import type { AppEnv } from "../middleware/auth";

interface TopicRow {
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
}

const dueRoutes = new Hono<AppEnv>();

dueRoutes.get("/", async (c) => {
  const asOfParam = c.req.query("asOf");
  let asOf: string;

  if (asOfParam === undefined || asOfParam === "") {
    asOf = getTodayInKolkata();
  } else if (isValidDateString(asOfParam)) {
    asOf = asOfParam;
  } else {
    return c.json(
      { error: "Invalid asOf date. Expected YYYY-MM-DD between 2000-01-01 and 2100-12-31." },
      400,
    );
  }

  const { userId } = c.get("auth");

  const topicRows = await queryAll<TopicRow>(
    c.env.DB,
    "SELECT id, subject, name FROM topics WHERE user_id = ? ORDER BY id ASC",
    [userId],
  );

  const logRows = await queryAll<LogRow>(
    c.env.DB,
    `SELECT
       l.id AS id,
       l.topic_id AS topicId,
       l.studied_on AS studiedOn,
       l.type AS type,
       l.minutes AS minutes
     FROM study_logs l
     INNER JOIN topics t ON t.id = l.topic_id
     WHERE t.user_id = ? AND l.studied_on <= ?
     ORDER BY l.studied_on ASC, l.id ASC`,
    [userId, asOf],
  );

  const topics: SpacedRepetitionTopic[] = topicRows.map((row) => ({
    id: Number(row.id),
    subject: row.subject,
    name: row.name,
  }));

  const logs: SpacedRepetitionLog[] = logRows.map((row) => ({
    id: Number(row.id),
    topicId: Number(row.topicId),
    studiedOn: row.studiedOn,
    type: row.type,
    minutes: Number(row.minutes),
  }));

  return c.json(computeDueResponse(topics, logs, asOf));
});

export default dueRoutes;
