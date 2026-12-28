import { addDays, getTodayInKolkata } from "../../shared/date";
import type { LogType } from "../../shared/types";
import { chunkArray } from "./db";

interface SampleTopicSeed {
  subject: string;
  name: string;
}

interface SampleLogSeed {
  subject: string;
  topicName: string;
  dayOffset: number;
  type: LogType;
  minutes: number;
}

const SAMPLE_TOPICS: readonly SampleTopicSeed[] = [
  { subject: "Algorithms", name: "Dynamic Programming" },
  { subject: "Algorithms", name: "Graph Traversal (BFS & DFS)" },
  { subject: "Databases", name: "B-Tree Indexing & WAL" },
  { subject: "Databases", name: "MVCC & Isolation Levels" },
  { subject: "Linear Algebra", name: "Eigenvalues & Eigenvectors" },
  { subject: "Operating Systems", name: "Virtual Memory & Page Tables" },
];

const SAMPLE_LOGS: readonly SampleLogSeed[] = [
  {
    subject: "Algorithms",
    topicName: "Dynamic Programming",
    dayOffset: -8,
    type: "study",
    minutes: 55,
  },
  {
    subject: "Algorithms",
    topicName: "Dynamic Programming",
    dayOffset: -7,
    type: "revision",
    minutes: 25,
  },
  {
    subject: "Algorithms",
    topicName: "Dynamic Programming",
    dayOffset: -4,
    type: "revision",
    minutes: 30,
  },
  {
    subject: "Algorithms",
    topicName: "Graph Traversal (BFS & DFS)",
    dayOffset: -3,
    type: "study",
    minutes: 45,
  },
  {
    subject: "Databases",
    topicName: "B-Tree Indexing & WAL",
    dayOffset: -1,
    type: "study",
    minutes: 40,
  },
  {
    subject: "Databases",
    topicName: "MVCC & Isolation Levels",
    dayOffset: -10,
    type: "study",
    minutes: 50,
  },
  {
    subject: "Databases",
    topicName: "MVCC & Isolation Levels",
    dayOffset: -9,
    type: "revision",
    minutes: 20,
  },
  {
    subject: "Linear Algebra",
    topicName: "Eigenvalues & Eigenvectors",
    dayOffset: -5,
    type: "study",
    minutes: 60,
  },
  {
    subject: "Linear Algebra",
    topicName: "Eigenvalues & Eigenvectors",
    dayOffset: -4,
    type: "revision",
    minutes: 25,
  },
  {
    subject: "Linear Algebra",
    topicName: "Eigenvalues & Eigenvectors",
    dayOffset: -1,
    type: "revision",
    minutes: 30,
  },
  {
    subject: "Operating Systems",
    topicName: "Virtual Memory & Page Tables",
    dayOffset: 0,
    type: "study",
    minutes: 45,
  },
];

// Max 13 rows * 6 bound parameters = 78 <= 80 (safely below D1's 100-parameter limit).
const LOG_INSERT_CHUNK_SIZE = 13;

export async function seedGuestSampleData(db: D1Database, userId: string): Promise<void> {
  const today = getTodayInKolkata();
  const statements: D1PreparedStatement[] = [];

  for (const topic of SAMPLE_TOPICS) {
    statements.push(
      db
        .prepare(
          `INSERT INTO topics (user_id, subject, name)
           SELECT ?, ?, ?
           WHERE NOT EXISTS (
             SELECT 1 FROM topics
             WHERE user_id = ? AND LOWER(subject) = LOWER(?) AND LOWER(name) = LOWER(?)
           )`,
        )
        .bind(userId, topic.subject, topic.name, userId, topic.subject, topic.name),
    );
  }

  for (const chunk of chunkArray(SAMPLE_LOGS, LOG_INSERT_CHUNK_SIZE)) {
    const placeholders = chunk
      .map(
        () =>
          `((SELECT id FROM topics WHERE user_id = ? AND LOWER(subject) = LOWER(?) AND LOWER(name) = LOWER(?) LIMIT 1), ?, ?, ?)`,
      )
      .join(", ");

    const params: unknown[] = [];
    for (const log of chunk) {
      params.push(
        userId,
        log.subject,
        log.topicName,
        addDays(today, log.dayOffset),
        log.type,
        log.minutes,
      );
    }

    statements.push(
      db
        .prepare(
          `INSERT INTO study_logs (topic_id, studied_on, type, minutes) VALUES ${placeholders}`,
        )
        .bind(...params),
    );
  }

  await db.batch(statements);
}
