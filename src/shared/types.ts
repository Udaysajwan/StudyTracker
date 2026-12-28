export type LogType = "study" | "revision";

export interface AuthUser {
  id: string;
  isGuest: boolean;
  createdAt: string;
}

export interface Topic {
  id: number;
  subject: string;
  name: string;
}

export interface TopicWithStats extends Topic {
  totalLogs: number;
  totalMinutes: number;
  lastStudiedOn: string | null;
}

export interface StudyLog {
  id: number;
  topicId: number;
  studiedOn: string; // YYYY-MM-DD
  type: LogType;
  minutes: number;
}

export interface StudyLogWithTopic extends StudyLog {
  subject: string;
  topicName: string;
}

export interface DueTopicItem {
  topicId: number;
  subject: string;
  name: string;
  firstStudiedOn: string;
  lastRevisedOn: string | null;
  revisionCount: number;
  intervalDays: number;
  nextDueOn: string;
  overdueDays: number; // >0 overdue, 0 due today, <0 upcoming
  status: "overdue" | "due" | "upcoming";
}

export interface DueResponse {
  asOf: string;
  due: DueTopicItem[];
  upcoming: DueTopicItem[];
}

export interface ReportsResponse {
  asOf: string;
  summary: {
    currentWeekRevisions: number;
    currentMonthRevisions: number;
    currentYearRevisions: number;
    totalRevisions: number;
    totalMinutes: number;    // sum of all study_logs.minutes (study + revision) <= asOf
    studyMinutes: number;    // sum of minutes where type === "study" <= asOf
    revisionMinutes: number; // sum of minutes where type === "revision" <= asOf
  };
  weekly: Array<{
    weekStart: string; // Monday YYYY-MM-DD
    weekEnd: string;   // Sunday YYYY-MM-DD
    label: string;
    revisions: number;
    studies: number;
    minutes: number;
  }>;
  monthly: Array<{
    month: string; // YYYY-MM
    label: string;
    revisions: number;
    studies: number;
    minutes: number;
  }>;
  yearly: Array<{
    year: string; // YYYY (contiguous from min(earliestLogYear, asOfYear) through asOfYear; [asOfYear] when empty)
    revisions: number;
    studies: number;
    minutes: number;
  }>;
}

export interface ExportPayloadV1 {
  version: 1;
  exportedAt: string;
  timezone: "Asia/Kolkata";
  topics: Array<{ subject: string; name: string }>;
  logs: Array<{
    subject: string;
    topicName: string;
    studiedOn: string;
    type: LogType;
    minutes: number;
  }>;
}

export interface ApiErrorBody {
  error: string;
  code?: string;
  details?: unknown;
}
