import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { addDays, getTodayInKolkata } from "../../shared/date";
import type { LogType, StudyLogWithTopic, TopicWithStats } from "../../shared/types";
import { ApiError, apiDelete, apiGet } from "../lib/api";
import { ConfirmDialog } from "./ConfirmDialog";

interface HistoryViewProps {
  topics: TopicWithStats[];
  refreshVersion: number;
  onEditLog: (log: StudyLogWithTopic) => void;
  onAddLog: (defaultDate?: string) => void;
  onMutated: () => Promise<void>;
}

type DateFilterMode = "day" | "range" | "all";
type TypeFilter = "all" | LogType;

export function HistoryView({
  topics,
  refreshVersion,
  onEditLog,
  onAddLog,
  onMutated,
}: HistoryViewProps) {
  const datePickerId = useId();
  const fromPickerId = useId();
  const toPickerId = useId();
  const topicFilterId = useId();

  const todayIst = getTodayInKolkata();
  const [dateMode, setDateMode] = useState<DateFilterMode>("day");
  const [selectedDate, setSelectedDate] = useState<string>(todayIst);
  const [fromDate, setFromDate] = useState<string>(addDays(todayIst, -6));
  const [toDate, setToDate] = useState<string>(todayIst);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [topicFilter, setTopicFilter] = useState<string>("all");

  const [logs, setLogs] = useState<StudyLogWithTopic[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<StudyLogWithTopic | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const activeTopicFilter =
    topicFilter === "all" || topics.some((t) => String(t.id) === topicFilter)
      ? topicFilter
      : "all";

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (dateMode === "day" && selectedDate) {
        params.set("date", selectedDate);
      } else if (dateMode === "range") {
        if (fromDate) params.set("from", fromDate);
        if (toDate) params.set("to", toDate);
      }
      if (typeFilter !== "all") {
        params.set("type", typeFilter);
      }
      if (activeTopicFilter !== "all") {
        params.set("topicId", activeTopicFilter);
      }
      params.set("limit", "200");

      const query = params.toString();
      const data = await apiGet<{ logs: StudyLogWithTopic[] }>(
        `/api/logs${query ? `?${query}` : ""}`,
      );
      setLogs(data.logs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load study history.");
    } finally {
      setLoading(false);
    }
  }, [dateMode, selectedDate, fromDate, toDate, typeFilter, activeTopicFilter]);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs, refreshVersion]);

  const totals = useMemo(() => {
    let studyMinutes = 0;
    let revisionMinutes = 0;
    for (const log of logs) {
      if (log.type === "study") {
        studyMinutes += log.minutes;
      } else {
        revisionMinutes += log.minutes;
      }
    }
    return {
      sessions: logs.length,
      studyMinutes,
      revisionMinutes,
      totalMinutes: studyMinutes + revisionMinutes,
    };
  }, [logs]);

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await apiDelete(`/api/logs/${deleteTarget.id}`);
      setDeleteTarget(null);
      await onMutated();
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : "Failed to delete log.");
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <section className="view-reveal stack-lg">
      <div className="view-header">
        <div>
          <h1 className="view-title">Study history</h1>
          <p className="view-subtitle">
            Inspect logged study and revision sessions by IST calendar date or range.
          </p>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={() => onAddLog(dateMode === "day" ? selectedDate : undefined)}
        >
          + Log session
        </button>
      </div>

      <div className="glass-panel panel-card stack-md">
        <div className="history-controls">
          <div className="segmented history-mode" role="group" aria-label="Date filter mode">
            <button
              type="button"
              className="segmented-btn"
              aria-pressed={dateMode === "day"}
              onClick={() => setDateMode("day")}
            >
              Day
            </button>
            <button
              type="button"
              className="segmented-btn"
              aria-pressed={dateMode === "range"}
              onClick={() => setDateMode("range")}
            >
              Range
            </button>
            <button
              type="button"
              className="segmented-btn"
              aria-pressed={dateMode === "all"}
              onClick={() => setDateMode("all")}
            >
              All
            </button>
          </div>

          {dateMode === "day" && (
            <div className="field field-compact">
              <label className="field-label" htmlFor={datePickerId}>
                Date (IST)
              </label>
              <input
                id={datePickerId}
                type="date"
                className="text-input mono"
                min="2000-01-01"
                max="2100-12-31"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
              />
            </div>
          )}

          {dateMode === "range" && (
            <div className="field-row">
              <div className="field field-compact">
                <label className="field-label" htmlFor={fromPickerId}>
                  From
                </label>
                <input
                  id={fromPickerId}
                  type="date"
                  className="text-input mono"
                  min="2000-01-01"
                  max="2100-12-31"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                />
              </div>
              <div className="field field-compact">
                <label className="field-label" htmlFor={toPickerId}>
                  To
                </label>
                <input
                  id={toPickerId}
                  type="date"
                  className="text-input mono"
                  min="2000-01-01"
                  max="2100-12-31"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className="field field-compact">
            <label className="field-label" htmlFor={topicFilterId}>
              Topic
            </label>
            <select
              id={topicFilterId}
              className="text-input"
              value={activeTopicFilter}
              onChange={(e) => setTopicFilter(e.target.value)}
            >
              <option value="all">All topics</option>
              {topics.map((t) => (
                <option key={t.id} value={String(t.id)}>
                  {t.subject} — {t.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="chip-row" role="group" aria-label="Filter by log type">
          {(["all", "study", "revision"] as const).map((t) => (
            <button
              key={t}
              type="button"
              className="chip"
              aria-pressed={typeFilter === t}
              onClick={() => setTypeFilter(t)}
            >
              {t === "all" ? "All types" : t === "study" ? "Study" : "Revision"}
            </button>
          ))}
        </div>
      </div>

      <div className="kpi-strip">
        <div className="glass-panel kpi-card">
          <span className="metric-label">Sessions</span>
          <span className="metric-value mono">{totals.sessions}</span>
        </div>
        <div className="glass-panel kpi-card">
          <span className="metric-label">Total minutes</span>
          <span className="metric-value mono">{totals.totalMinutes}m</span>
        </div>
        <div className="glass-panel kpi-card">
          <span className="metric-label">Study</span>
          <span className="metric-value mono">{totals.studyMinutes}m</span>
        </div>
        <div className="glass-panel kpi-card">
          <span className="metric-label">Revision</span>
          <span className="metric-value mono">{totals.revisionMinutes}m</span>
        </div>
      </div>

      {error && (
        <div className="banner banner-error" role="alert">
          {error}
        </div>
      )}

      {loading && logs.length === 0 ? (
        <div className="glass-panel panel-card">
          <p>Loading study logs…</p>
        </div>
      ) : logs.length === 0 ? (
        <div className="glass-panel empty-state">
          <h2>No study logs for this filter</h2>
          <p>
            Log a session for this date or switch to Range / All to inspect earlier activity.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onAddLog(dateMode === "day" ? selectedDate : undefined)}
          >
            Log session
          </button>
        </div>
      ) : (
        <div className="log-list">
          {logs.map((log) => (
            <article key={log.id} className="glass-panel log-row">
              <div className="log-main">
                <div className="log-badges">
                  <span className="pill">{log.subject}</span>
                  <span
                    className={
                      log.type === "revision" ? "pill pill-revision" : "pill pill-study"
                    }
                  >
                    {log.type === "revision" ? "Revision" : "Study"}
                  </span>
                </div>
                <h2 className="log-topic">{log.topicName}</h2>
              </div>

              <div className="log-meta">
                <span className="mono">{log.studiedOn}</span>
                <span className="mono log-minutes">{log.minutes} min</span>
              </div>

              <div className="log-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onEditLog(log)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-danger-text"
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteTarget(log);
                  }}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete study log?"
        description={
          deleteTarget
            ? `Remove the ${deleteTarget.minutes}-minute ${deleteTarget.type} log for "${deleteTarget.subject} — ${deleteTarget.topicName}" on ${deleteTarget.studiedOn}?`
            : ""
        }
        confirmLabel="Delete log"
        busy={deleteBusy}
        error={deleteError}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!deleteBusy) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      />
    </section>
  );
}
