export interface DueTopicItem {
  id: number;
  subject: string;
  topic: string;
  intervalDays: 1 | 3 | 7 | 21;
  dueLabel: string;
  status: "overdue" | "due";
  lastStudiedOn: string;
  minutesEstimate: number;
  color: string;
}

export interface WeeklyBarPoint {
  day: string;
  studyMinutes: number;
  revisions: number;
}

export interface DashboardSnapshot {
  greetingName: string;
  dateLabel: string;
  weeklyMinutes: number;
  weeklyGoalMinutes: number;
  streakDays: number;
  dueToday: DueTopicItem[];
  weeklyActivity: WeeklyBarPoint[];
}

export const SAMPLE_DASHBOARD: DashboardSnapshot = {
  greetingName: "Uday",
  dateLabel: "Monday, 28 Dec",
  weeklyMinutes: 465,
  weeklyGoalMinutes: 600,
  streakDays: 9,
  dueToday: [
    {
      id: 1,
      subject: "Algorithms",
      topic: "Dynamic Programming — Knapsack",
      intervalDays: 3,
      dueLabel: "Overdue 1d",
      status: "overdue",
      lastStudiedOn: "24 Dec",
      minutesEstimate: 25,
      color: "#6366f1",
    },
    {
      id: 2,
      subject: "Operating Systems",
      topic: "Virtual Memory & Paging",
      intervalDays: 7,
      dueLabel: "Due today",
      status: "due",
      lastStudiedOn: "21 Dec",
      minutesEstimate: 20,
      color: "#0ea5e9",
    },
    {
      id: 3,
      subject: "Databases",
      topic: "B-Tree Indexing & Transactions",
      intervalDays: 1,
      dueLabel: "Due today",
      status: "due",
      lastStudiedOn: "27 Dec",
      minutesEstimate: 15,
      color: "#10b981",
    },
    {
      id: 4,
      subject: "Computer Networks",
      topic: "TCP Congestion Control",
      intervalDays: 21,
      dueLabel: "Due today",
      status: "due",
      lastStudiedOn: "07 Dec",
      minutesEstimate: 30,
      color: "#f59e0b",
    },
  ],
  weeklyActivity: [
    { day: "Mon", studyMinutes: 65, revisions: 3 },
    { day: "Tue", studyMinutes: 80, revisions: 4 },
    { day: "Wed", studyMinutes: 45, revisions: 2 },
    { day: "Thu", studyMinutes: 95, revisions: 5 },
    { day: "Fri", studyMinutes: 70, revisions: 3 },
    { day: "Sat", studyMinutes: 60, revisions: 4 },
    { day: "Sun", studyMinutes: 50, revisions: 2 },
  ],
};

export function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}
