import { Hono } from "hono";
import type { ExportPayloadV1, LogType } from "../../shared/types";
import { serializeStudyLogsCsv, type CsvExportRow } from "../lib/csv";
import { queryAll } from "../lib/db";
import type { AppEnv } from "../middleware/auth";

interface TopicRow {
  id: number;
  subject: string;
  name: string;
}

interface ExportLogRow {
  subject: string;
  topicName: string;
  studiedOn: string;
  type: LogType;
  minutes: number;
}

const exportRoutes = new Hono<AppEnv>();

exportRoutes.get("/", async (c) => {
  const format = c.req.query("format");
  if (format !== "csv" && format !== "json") {
    return c.json(
      { error: 'Invalid export format. Expected "csv" or "json".' },
      400,
    );
  }

  const { userId } = c.get("auth");

  if (format === "csv") {
    const rows = await queryAll<CsvExportRow>(
      c.env.DB,
      `SELECT
         t.subject AS subject,
         t.name AS topic,
         l.studied_on AS studiedOn,
         l.type AS type,
         l.minutes AS minutes
       FROM study_logs l
       INNER JOIN topics t ON t.id = l.topic_id
       WHERE t.user_id = ?
       ORDER BY l.studied_on DESC, l.id DESC`,
      [userId],
    );

    const csv = serializeStudyLogsCsv(
      rows.map((r) => ({
        subject: r.subject,
        topic: r.topic,
        studiedOn: r.studiedOn,
        type: r.type,
        minutes: Number(r.minutes),
      })),
    );

    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="studytrack-export.csv"',
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const topicRows = await queryAll<TopicRow>(
    c.env.DB,
    `SELECT id, subject, name
     FROM topics
     WHERE user_id = ?
     ORDER BY subject ASC, name ASC, id ASC`,
    [userId],
  );

  const logRows = await queryAll<ExportLogRow>(
    c.env.DB,
    `SELECT
       t.subject AS subject,
       t.name AS topicName,
       l.studied_on AS studiedOn,
       l.type AS type,
       l.minutes AS minutes
     FROM study_logs l
     INNER JOIN topics t ON t.id = l.topic_id
     WHERE t.user_id = ?
     ORDER BY l.studied_on DESC, l.id DESC`,
    [userId],
  );

  const payload: ExportPayloadV1 = {
    version: 1,
    exportedAt: new Date().toISOString(),
    timezone: "Asia/Kolkata",
    topics: topicRows.map((t) => ({
      subject: t.subject,
      name: t.name,
    })),
    logs: logRows.map((l) => ({
      subject: l.subject,
      topicName: l.topicName,
      studiedOn: l.studiedOn,
      type: l.type,
      minutes: Number(l.minutes),
    })),
  };

  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="studytrack-export.json"',
      "X-Content-Type-Options": "nosniff",
    },
  });
});

export default exportRoutes;
