import { addDays, diffDays } from "./date";
import type { DueResponse, DueTopicItem, LogType } from "./types";

export const INTERVALS = [1, 3, 7, 21] as const;

export interface SpacedRepetitionTopic {
  id: number;
  subject: string;
  name: string;
}

export interface SpacedRepetitionLog {
  id: number;
  topicId: number;
  studiedOn: string;
  type: LogType;
  minutes?: number;
}

export function computeDueTopicItem(
  topic: SpacedRepetitionTopic,
  topicLogs: readonly SpacedRepetitionLog[],
  asOf: string,
): DueTopicItem | null {
  const eligible = topicLogs
    .filter((log) => log.studiedOn <= asOf)
    .sort((a, b) => a.studiedOn.localeCompare(b.studiedOn) || a.id - b.id);

  if (eligible.length === 0) {
    return null;
  }

  const firstStudyIndex = eligible.findIndex((log) => log.type === "study");
  const anchorIndex = firstStudyIndex >= 0 ? firstStudyIndex : 0;
  const anchorLog = eligible[anchorIndex];

  const firstStudiedOn = anchorLog.studiedOn;
  let anchorDate = anchorLog.studiedOn;
  let lastRevisedOn: string | null = null;
  let revisionCount = 0;
  let intervalIndex = 0;

  for (let i = anchorIndex + 1; i < eligible.length; i++) {
    const log = eligible[i];
    if (log.type === "revision") {
      revisionCount += 1;
      lastRevisedOn = log.studiedOn;
      anchorDate = log.studiedOn;
      intervalIndex = Math.min(intervalIndex + 1, INTERVALS.length - 1);
    }
  }

  const intervalDays = INTERVALS[intervalIndex];
  const nextDueOn = addDays(anchorDate, intervalDays);
  const overdueDays = diffDays(nextDueOn, asOf);
  const status: DueTopicItem["status"] =
    overdueDays > 0 ? "overdue" : overdueDays === 0 ? "due" : "upcoming";

  return {
    topicId: topic.id,
    subject: topic.subject,
    name: topic.name,
    firstStudiedOn,
    lastRevisedOn,
    revisionCount,
    intervalDays,
    nextDueOn,
    overdueDays,
    status,
  };
}

export function computeDueResponse(
  topics: readonly SpacedRepetitionTopic[],
  logs: readonly SpacedRepetitionLog[],
  asOf: string,
): DueResponse {
  const logsByTopic = new Map<number, SpacedRepetitionLog[]>();
  for (const log of logs) {
    if (log.studiedOn > asOf) continue;
    const list = logsByTopic.get(log.topicId);
    if (list) {
      list.push(log);
    } else {
      logsByTopic.set(log.topicId, [log]);
    }
  }

  const upcomingCutoff = addDays(asOf, 7);
  const due: DueTopicItem[] = [];
  const upcoming: DueTopicItem[] = [];

  for (const topic of topics) {
    const topicLogs = logsByTopic.get(topic.id);
    if (!topicLogs || topicLogs.length === 0) {
      continue;
    }
    const item = computeDueTopicItem(topic, topicLogs, asOf);
    if (!item) {
      continue;
    }
    if (item.nextDueOn <= asOf) {
      due.push(item);
    } else if (item.nextDueOn <= upcomingCutoff) {
      upcoming.push(item);
    }
  }

  due.sort(
    (a, b) =>
      b.overdueDays - a.overdueDays ||
      a.nextDueOn.localeCompare(b.nextDueOn) ||
      a.topicId - b.topicId,
  );

  upcoming.sort(
    (a, b) => a.nextDueOn.localeCompare(b.nextDueOn) || a.topicId - b.topicId,
  );

  return {
    asOf,
    due,
    upcoming,
  };
}
