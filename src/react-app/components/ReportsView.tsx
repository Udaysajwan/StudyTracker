import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
  type ChartOptions,
} from "chart.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Bar } from "react-chartjs-2";
import type { ReportsResponse } from "../../shared/types";
import { ApiError, apiGet } from "../lib/api";

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  Filler,
);

interface ReportsViewProps {
  refreshVersion: number;
  resolvedTheme: "light" | "dark";
}

function formatDuration(totalMinutes: number): string {
  if (totalMinutes < 60) {
    return `${totalMinutes}m`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins === 0 ? `${hours}h` : `${hours}h ${mins}m`;
}

export function ReportsView({ refreshVersion, resolvedTheme }: ReportsViewProps) {
  const [data, setData] = useState<ReportsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiGet<ReportsResponse>("/api/reports");
      setData(response);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load reports.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchReports();
  }, [fetchReports, refreshVersion]);

  const palette = useMemo(() => {
    const isDark = resolvedTheme === "dark";
    return {
      text: isDark ? "#94a3b8" : "#475569",
      title: isDark ? "#edf2f7" : "#0f172a",
      grid: isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(15, 23, 42, 0.08)",
      tooltipBg: isDark ? "rgba(15, 23, 42, 0.94)" : "rgba(255, 255, 255, 0.96)",
      tooltipBorder: isDark ? "rgba(255, 255, 255, 0.16)" : "rgba(15, 23, 42, 0.14)",
      revisions: isDark ? "#2dd4bf" : "#0d9488",
      studies: isDark ? "rgba(148, 163, 184, 0.45)" : "rgba(100, 116, 139, 0.42)",
    };
  }, [resolvedTheme]);

  const chartOptions = useMemo<ChartOptions<"bar">>(() => {
    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: reducedMotion ? false : { duration: 220 },
      interaction: {
        mode: "index",
        intersect: false,
      },
      plugins: {
        legend: {
          position: "top",
          align: "end",
          labels: {
            color: palette.text,
            boxWidth: 12,
            boxHeight: 12,
            usePointStyle: true,
            pointStyle: "rectRounded",
          },
        },
        tooltip: {
          backgroundColor: palette.tooltipBg,
          titleColor: palette.title,
          bodyColor: palette.title,
          borderColor: palette.tooltipBorder,
          borderWidth: 1,
          padding: 10,
        },
      },
      scales: {
        x: {
          ticks: {
            color: palette.text,
            maxRotation: 0,
            autoSkip: true,
          },
          grid: {
            display: false,
          },
        },
        y: {
          beginAtZero: true,
          ticks: {
            color: palette.text,
            precision: 0,
          },
          grid: {
            color: palette.grid,
          },
        },
      },
    };
  }, [palette]);

  const weeklyChartData = useMemo(() => {
    const buckets = data?.weekly ?? [];
    return {
      labels: buckets.map((b) => b.label),
      datasets: [
        {
          label: "Revisions",
          data: buckets.map((b) => b.revisions),
          backgroundColor: palette.revisions,
          borderRadius: 6,
        },
        {
          label: "Studies",
          data: buckets.map((b) => b.studies),
          backgroundColor: palette.studies,
          borderRadius: 6,
        },
      ],
    };
  }, [data, palette]);

  const monthlyChartData = useMemo(() => {
    const buckets = data?.monthly ?? [];
    return {
      labels: buckets.map((b) => b.label),
      datasets: [
        {
          label: "Revisions",
          data: buckets.map((b) => b.revisions),
          backgroundColor: palette.revisions,
          borderRadius: 6,
        },
        {
          label: "Studies",
          data: buckets.map((b) => b.studies),
          backgroundColor: palette.studies,
          borderRadius: 6,
        },
      ],
    };
  }, [data, palette]);

  const yearlyChartData = useMemo(() => {
    const buckets = data?.yearly ?? [];
    return {
      labels: buckets.map((b) => b.year),
      datasets: [
        {
          label: "Revisions",
          data: buckets.map((b) => b.revisions),
          backgroundColor: palette.revisions,
          borderRadius: 6,
        },
        {
          label: "Studies",
          data: buckets.map((b) => b.studies),
          backgroundColor: palette.studies,
          borderRadius: 6,
        },
      ],
    };
  }, [data, palette]);

  return (
    <section className="view-reveal stack-lg">
      <div className="view-header">
        <div>
          <h1 className="view-title">Progress reports</h1>
          <p className="view-subtitle">
            Revision and study counts rolled up by Monday-start weeks, calendar months, and years in Asia/Kolkata.
          </p>
        </div>
        {data?.asOf && (
          <span className="mono muted-sm">Through {data.asOf} IST</span>
        )}
      </div>

      {error && (
        <div className="banner banner-error" role="alert">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="glass-panel panel-card">
          <p>Loading reports…</p>
        </div>
      ) : (
        data && (
          <>
            <div className="kpi-strip">
              <div className="glass-panel kpi-card">
                <span className="metric-label">This week (Mon start)</span>
                <span className="metric-value mono">
                  {data.summary.currentWeekRevisions} rev
                </span>
              </div>
              <div className="glass-panel kpi-card">
                <span className="metric-label">This month</span>
                <span className="metric-value mono">
                  {data.summary.currentMonthRevisions} rev
                </span>
              </div>
              <div className="glass-panel kpi-card">
                <span className="metric-label">This year</span>
                <span className="metric-value mono">
                  {data.summary.currentYearRevisions} rev
                </span>
              </div>
              <div className="glass-panel kpi-card">
                <span className="metric-label">Total time</span>
                <span className="metric-value mono">
                  {formatDuration(data.summary.totalMinutes)}
                </span>
                <span className="muted-sm mono">
                  {formatDuration(data.summary.studyMinutes)} study ·{" "}
                  {formatDuration(data.summary.revisionMinutes)} rev
                </span>
              </div>
            </div>

            <div className="charts-grid">
              <article className="glass-panel chart-card">
                <div className="chart-head">
                  <h2>Weekly revisions (Monday start)</h2>
                  <span className="muted-sm">Last 12 weeks</span>
                </div>
                <div className="chart-frame">
                  <Bar data={weeklyChartData} options={chartOptions} />
                </div>
              </article>

              <article className="glass-panel chart-card">
                <div className="chart-head">
                  <h2>Monthly revisions</h2>
                  <span className="muted-sm">Last 12 months</span>
                </div>
                <div className="chart-frame">
                  <Bar data={monthlyChartData} options={chartOptions} />
                </div>
              </article>

              <article className="glass-panel chart-card chart-card-wide">
                <div className="chart-head">
                  <h2>Yearly revisions</h2>
                  <span className="muted-sm mono">
                    Total {data.summary.totalRevisions} revisions
                  </span>
                </div>
                <div className="chart-frame">
                  <Bar data={yearlyChartData} options={chartOptions} />
                </div>
              </article>
            </div>
          </>
        )
      )}
    </section>
  );
}
