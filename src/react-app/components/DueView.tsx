import { useCallback, useEffect, useState } from "react";
import type { DueResponse, DueTopicItem } from "../../shared/types";
import { ApiError, apiGet } from "../lib/api";

interface DueViewProps {
  refreshVersion: number;
  onMarkRevised: (topicId: number) => void;
  onOpenLogSession: () => void;
}

function formatIntervalBadge(item: DueTopicItem): string {
  if (item.intervalDays === 21 && item.revisionCount >= 4) {
    return "Every 21d";
  }
  return `${item.intervalDays}d`;
}

export function DueView({
  refreshVersion,
  onMarkRevised,
  onOpenLogSession,
}: DueViewProps) {
  const [data, setData] = useState<DueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchDue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiGet<DueResponse>("/api/due");
      setData(response);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load due revisions.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchDue();
  }, [fetchDue, refreshVersion]);

  const dueItems = data?.due ?? [];
  const upcomingItems = data?.upcoming ?? [];
  const overdueCount = dueItems.filter((item) => item.overdueDays > 0).length;
  const dueTodayCount = dueItems.filter((item) => item.overdueDays === 0).length;

  return (
    <section className="view-reveal stack-lg">
      <div className="view-header">
        <div>
          <h1 className="view-title">Due queue</h1>
          <p className="view-subtitle">
            Spaced-repetition revisions scheduled at 1, 3, 7, and 21 days from your last study or revision in IST.
          </p>
        </div>

        <button type="button" className="btn btn-primary" onClick={onOpenLogSession}>
          + Log session
        </button>
      </div>

      <div className="kpi-strip">
        <div className="glass-panel kpi-card">
          <span className="metric-label">Due now</span>
          <span className="metric-value mono">{dueItems.length}</span>
        </div>
        <div className="glass-panel kpi-card">
          <span className="metric-label">Overdue</span>
          <span className="metric-value mono">{overdueCount}</span>
        </div>
        <div className="glass-panel kpi-card">
          <span className="metric-label">Due today</span>
          <span className="metric-value mono">{dueTodayCount}</span>
        </div>
        <div className="glass-panel kpi-card">
          <span className="metric-label">Next 7 days</span>
          <span className="metric-value mono">{upcomingItems.length}</span>
        </div>
      </div>

      {error && (
        <div className="banner banner-error" role="alert">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="glass-panel panel-card">
          <p>Loading due revisions…</p>
        </div>
      ) : (
        <>
          <div className="stack-md">
            <div className="section-head">
              <h2 className="section-title">Due today and overdue</h2>
              {data?.asOf && (
                <span className="mono muted-sm">As of {data.asOf} IST</span>
              )}
            </div>

            {dueItems.length === 0 ? (
              <div className="glass-panel empty-state">
                <h3>All caught up for today</h3>
                <p>
                  No revisions are due or overdue right now. Log a new study session or check upcoming topics below.
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={onOpenLogSession}
                >
                  Log study session
                </button>
              </div>
            ) : (
              <div className="due-grid">
                {dueItems.map((item) => (
                  <article key={item.topicId} className="glass-panel due-card">
                    <div className="due-card-head">
                      <div className="log-badges">
                        <span className="pill">{item.subject}</span>
                        <span className="pill pill-interval mono">
                          {formatIntervalBadge(item)}
                        </span>
                      </div>
                      <span
                        className={
                          item.overdueDays > 0
                            ? "pill pill-overdue mono"
                            : "pill pill-due mono"
                        }
                      >
                        {item.overdueDays > 0
                          ? `Overdue ${item.overdueDays}d`
                          : "Due today"}
                      </span>
                    </div>

                    <h3 className="topic-title">{item.name}</h3>

                    <dl className="due-meta">
                      <div>
                        <dt>Scheduled</dt>
                        <dd className="mono">{item.nextDueOn}</dd>
                      </div>
                      <div>
                        <dt>Revisions</dt>
                        <dd className="mono">{item.revisionCount}</dd>
                      </div>
                      <div>
                        <dt>First studied</dt>
                        <dd className="mono">{item.firstStudiedOn}</dd>
                      </div>
                      <div>
                        <dt>Last revised</dt>
                        <dd className="mono">{item.lastRevisedOn ?? "—"}</dd>
                      </div>
                    </dl>

                    <div className="due-card-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-block"
                        onClick={() => onMarkRevised(item.topicId)}
                      >
                        Mark revised
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>

          <div className="stack-md">
            <div className="section-head">
              <h2 className="section-title">Upcoming (next 7 days)</h2>
            </div>

            {upcomingItems.length === 0 ? (
              <div className="glass-panel panel-card">
                <p>No topics scheduled in the next 7 days.</p>
              </div>
            ) : (
              <div className="log-list">
                {upcomingItems.map((item) => (
                  <article key={item.topicId} className="glass-panel log-row">
                    <div className="log-main">
                      <div className="log-badges">
                        <span className="pill">{item.subject}</span>
                        <span className="pill pill-interval mono">
                          {formatIntervalBadge(item)}
                        </span>
                        <span className="pill pill-upcoming mono">
                          In {Math.abs(item.overdueDays)}d
                        </span>
                      </div>
                      <h3 className="log-topic">{item.name}</h3>
                    </div>

                    <div className="log-meta">
                      <span className="mono">Due {item.nextDueOn}</span>
                      <span className="mono">{item.revisionCount} rev</span>
                    </div>

                    <div className="log-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => onMarkRevised(item.topicId)}
                      >
                        Revise early
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
