import { Hono } from "hono";
import {
  addDays,
  getMondayWeekStart,
  getMonthKey,
  getTodayInKolkata,
  getWeekEnd,
  getYearKey,
  isValidDateString,
} from "../../shared/date";
import type { LogType, ReportsResponse } from "../../shared/types";
import { queryAll } from "../lib/db";
import type { AppEnv } from "../middleware/auth";

interface ReportLogRow {
  id: number;
  studiedOn: string;
  type: LogType;
  minutes: number;
}

interface BucketAccumulator {
  revisions: number;
  studies: number;
  minutes: number;
}

const WEEK_LABEL_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
});

const MONTH_LABEL_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  year: "2-digit",
});

function formatWeekLabel(weekStart: string): string {
  const year = Number(weekStart.slice(0, 4));
  const month = Number(weekStart.slice(5, 7));
  const day = Number(weekStart.slice(8, 10));
  return WEEK_LABEL_FORMATTER.format(new Date(Date.UTC(year, month - 1, day)));
}

function formatMonthLabel(year: number, month: number): string {
  return MONTH_LABEL_FORMATTER.format(new Date(Date.UTC(year, month - 1, 1)));
}

const reportsRoutes = new Hono<AppEnv>();

reportsRoutes.get("/", async (c) => {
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

  const rows = await queryAll<ReportLogRow>(
    c.env.DB,
    `SELECT
       l.id AS id,
       l.studied_on AS studiedOn,
       l.type AS type,
       l.minutes AS minutes
     FROM study_logs l
     INNER JOIN topics t ON t.id = l.topic_id
     WHERE t.user_id = ? AND l.studied_on <= ?
     ORDER BY l.studied_on ASC, l.id ASC`,
    [userId, asOf],
  );

  const currentWeekStart = getMondayWeekStart(asOf);
  const currentMonthKey = getMonthKey(asOf);
  const currentYearKey = getYearKey(asOf);

  let currentWeekRevisions = 0;
  let currentMonthRevisions = 0;
  let currentYearRevisions = 0;
  let totalRevisions = 0;
  let studyMinutes = 0;
  let revisionMinutes = 0;

  const weeklyMap = new Map<string, BucketAccumulator>();
  const monthlyMap = new Map<string, BucketAccumulator>();
  const yearlyMap = new Map<string, BucketAccumulator>();

  let earliestLogYear = Number(currentYearKey);

  for (const row of rows) {
    const minutes = Number(row.minutes);
    const weekStart = getMondayWeekStart(row.studiedOn);
    const monthKey = getMonthKey(row.studiedOn);
    const yearKey = getYearKey(row.studiedOn);

    const logYearNum = Number(yearKey);
    if (logYearNum < earliestLogYear) {
      earliestLogYear = logYearNum;
    }

    if (row.type === "revision") {
      totalRevisions += 1;
      revisionMinutes += minutes;
      if (weekStart === currentWeekStart) currentWeekRevisions += 1;
      if (monthKey === currentMonthKey) currentMonthRevisions += 1;
      if (yearKey === currentYearKey) currentYearRevisions += 1;
    } else {
      studyMinutes += minutes;
    }

    const addToBucket = (map: Map<string, BucketAccumulator>, key: string) => {
      const existing = map.get(key);
      if (existing) {
        if (row.type === "revision") existing.revisions += 1;
        else existing.studies += 1;
        existing.minutes += minutes;
      } else {
        map.set(key, {
          revisions: row.type === "revision" ? 1 : 0,
          studies: row.type === "study" ? 1 : 0,
          minutes,
        });
      }
    };

    addToBucket(weeklyMap, weekStart);
    addToBucket(monthlyMap, monthKey);
    addToBucket(yearlyMap, yearKey);
  }

  const weekly: ReportsResponse["weekly"] = [];
  for (let i = 11; i >= 0; i--) {
    const weekStart = addDays(currentWeekStart, -7 * i);
    const weekEnd = getWeekEnd(weekStart);
    const stats = weeklyMap.get(weekStart);
    weekly.push({
      weekStart,
      weekEnd,
      label: formatWeekLabel(weekStart),
      revisions: stats?.revisions ?? 0,
      studies: stats?.studies ?? 0,
      minutes: stats?.minutes ?? 0,
    });
  }

  const asOfYearNum = Number(currentYearKey);
  const asOfMonthNum = Number(asOf.slice(5, 7));
  const monthly: ReportsResponse["monthly"] = [];
  for (let i = 11; i >= 0; i--) {
    const utc = new Date(Date.UTC(asOfYearNum, asOfMonthNum - 1 - i, 1));
    const y = utc.getUTCFullYear();
    const m = utc.getUTCMonth() + 1;
    const monthKey = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
    const stats = monthlyMap.get(monthKey);
    monthly.push({
      month: monthKey,
      label: formatMonthLabel(y, m),
      revisions: stats?.revisions ?? 0,
      studies: stats?.studies ?? 0,
      minutes: stats?.minutes ?? 0,
    });
  }

  const yearly: ReportsResponse["yearly"] = [];
  const startYear = rows.length > 0 ? Math.min(earliestLogYear, asOfYearNum) : asOfYearNum;
  for (let y = startYear; y <= asOfYearNum; y++) {
    const yearKey = String(y).padStart(4, "0");
    const stats = yearlyMap.get(yearKey);
    yearly.push({
      year: yearKey,
      revisions: stats?.revisions ?? 0,
      studies: stats?.studies ?? 0,
      minutes: stats?.minutes ?? 0,
    });
  }

  const response: ReportsResponse = {
    asOf,
    summary: {
      currentWeekRevisions,
      currentMonthRevisions,
      currentYearRevisions,
      totalRevisions,
      totalMinutes: studyMinutes + revisionMinutes,
      studyMinutes,
      revisionMinutes,
    },
    weekly,
    monthly,
    yearly,
  };

  return c.json(response);
});

export default reportsRoutes;
