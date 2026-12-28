import { useId, useMemo, useState, type FormEvent } from "react";
import type { TopicWithStats } from "../../shared/types";
import { SUBJECT_MAX_LENGTH, TOPIC_NAME_MAX_LENGTH } from "../../shared/validation";
import { ApiError, apiDelete, apiPost, apiPut } from "../lib/api";
import { ConfirmDialog } from "./ConfirmDialog";

interface TopicsViewProps {
  topics: TopicWithStats[];
  loading: boolean;
  error: string | null;
  onRefresh: () => Promise<void>;
  onQuickLog: (topicId: number) => void;
}

function formatDuration(totalMinutes: number): string {
  if (totalMinutes < 60) {
    return `${totalMinutes}m`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins === 0 ? `${hours}h` : `${hours}h ${mins}m`;
}

export function TopicsView({
  topics,
  loading,
  error,
  onRefresh,
  onQuickLog,
}: TopicsViewProps) {
  const subjectInputId = useId();
  const nameInputId = useId();
  const subjectListId = useId();

  const [selectedSubject, setSelectedSubject] = useState<string>("all");
  const [collapsedSubjects, setCollapsedSubjects] = useState<Set<string>>(() => new Set());
  const [formOpen, setFormOpen] = useState(false);
  const [editingTopic, setEditingTopic] = useState<TopicWithStats | null>(null);
  const [subject, setSubject] = useState("");
  const [name, setName] = useState("");
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<TopicWithStats | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const subjects = useMemo(() => {
    const map = new Map<string, string>();
    for (const topic of topics) {
      const key = topic.subject.toLowerCase();
      if (!map.has(key)) {
        map.set(key, topic.subject);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [topics]);

  const activeSubjectFilter =
    selectedSubject === "all" ||
    subjects.some((s) => s.toLowerCase() === selectedSubject.toLowerCase())
      ? selectedSubject
      : "all";

  const visibleTopics = useMemo(() => {
    if (activeSubjectFilter === "all") {
      return topics;
    }
    const target = activeSubjectFilter.toLowerCase();
    return topics.filter((t) => t.subject.toLowerCase() === target);
  }, [topics, activeSubjectFilter]);

  const groupedSubjects = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        subject: string;
        topics: TopicWithStats[];
        totalLogs: number;
        totalMinutes: number;
      }
    >();

    for (const topic of visibleTopics) {
      const key = topic.subject.toLowerCase();
      let group = groups.get(key);
      if (!group) {
        group = {
          key,
          subject: topic.subject,
          topics: [],
          totalLogs: 0,
          totalMinutes: 0,
        };
        groups.set(key, group);
      }
      group.topics.push(topic);
      group.totalLogs += topic.totalLogs;
      group.totalMinutes += topic.totalMinutes;
    }

    return Array.from(groups.values()).sort((a, b) => a.subject.localeCompare(b.subject));
  }, [visibleTopics]);

  function toggleSubject(key: string) {
    setCollapsedSubjects((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  function openCreateForm(presetSubject?: string) {
    setEditingTopic(null);
    const nextSubject =
      presetSubject ?? (activeSubjectFilter === "all" ? "" : activeSubjectFilter);
    setSubject(nextSubject);
    setName("");
    setFormError(null);
    setFormOpen(true);
    if (nextSubject) {
      const key = nextSubject.toLowerCase();
      setCollapsedSubjects((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  }

  function openEditForm(topic: TopicWithStats) {
    setEditingTopic(topic);
    setSubject(topic.subject);
    setName(topic.name);
    setFormError(null);
    setFormOpen(true);
  }

  async function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const trimmedSubject = subject.trim();
    const trimmedName = name.trim();
    if (!trimmedSubject || !trimmedName) {
      setFormError("Both subject and topic name are required.");
      return;
    }

    setFormBusy(true);
    try {
      if (editingTopic) {
        await apiPut(`/api/topics/${editingTopic.id}`, {
          subject: trimmedSubject,
          name: trimmedName,
        });
      } else {
        await apiPost("/api/topics", {
          subject: trimmedSubject,
          name: trimmedName,
        });
      }
      setFormOpen(false);
      setEditingTopic(null);
      setSubject("");
      setName("");
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Failed to save topic.");
    } finally {
      setFormBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await apiDelete(`/api/topics/${deleteTarget.id}`);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : "Failed to delete topic.");
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <section className="view-reveal stack-lg">
      <div className="view-header">
        <div>
          <h1 className="view-title">Subjects and topics</h1>
          <p className="view-subtitle">
            Organize what you are studying by subject and launch study or revision logs in one click.
          </p>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={() => openCreateForm()}
        >
          + New subject / topic
        </button>
      </div>

      {formOpen && (
        <form className="glass-panel panel-card stack-md" onSubmit={handleFormSubmit}>
          <div className="modal-header">
            <h2>{editingTopic ? "Edit topic" : "Add topic"}</h2>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setFormOpen(false);
                setEditingTopic(null);
                setFormError(null);
              }}
              disabled={formBusy}
            >
              Close
            </button>
          </div>

          {formError && (
            <div className="banner banner-error" role="alert">
              {formError}
            </div>
          )}

          <div className="field-row">
            <div className="field">
              <label className="field-label" htmlFor={subjectInputId}>
                Subject
              </label>
              <input
                id={subjectInputId}
                type="text"
                list={subjectListId}
                className="text-input"
                maxLength={SUBJECT_MAX_LENGTH}
                required
                placeholder="e.g. Algorithms"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                disabled={formBusy}
              />
              <datalist id={subjectListId}>
                {subjects.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>

            <div className="field">
              <label className="field-label" htmlFor={nameInputId}>
                Topic name
              </label>
              <input
                id={nameInputId}
                type="text"
                className="text-input"
                maxLength={TOPIC_NAME_MAX_LENGTH}
                required
                placeholder="e.g. Dynamic Programming"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={formBusy}
              />
            </div>
          </div>

          <div className="inline-actions">
            <button type="submit" className="btn btn-primary" disabled={formBusy}>
              {formBusy
                ? "Saving…"
                : editingTopic
                  ? "Save changes"
                  : "Create topic"}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setFormOpen(false);
                setEditingTopic(null);
              }}
              disabled={formBusy}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {error && (
        <div className="banner banner-error" role="alert">
          {error}
        </div>
      )}

      {subjects.length > 0 && (
        <div className="chip-row" role="group" aria-label="Filter by subject">
          <button
            type="button"
            className="chip"
            aria-pressed={activeSubjectFilter === "all"}
            onClick={() => setSelectedSubject("all")}
          >
            All ({topics.length})
          </button>
          {subjects.map((s) => {
            const count = topics.filter(
              (t) => t.subject.toLowerCase() === s.toLowerCase(),
            ).length;
            return (
              <button
                key={s}
                type="button"
                className="chip"
                aria-pressed={activeSubjectFilter.toLowerCase() === s.toLowerCase()}
                onClick={() => setSelectedSubject(s)}
              >
                {s} ({count})
              </button>
            );
          })}
        </div>
      )}

      {loading && topics.length === 0 ? (
        <div className="glass-panel panel-card">
          <p>Loading topics…</p>
        </div>
      ) : visibleTopics.length === 0 ? (
        <div className="glass-panel empty-state">
          <h2>No topics yet</h2>
          <p>
            Create your first subject and topic to start logging study and revision sessions.
          </p>
          <button type="button" className="btn btn-primary" onClick={() => openCreateForm()}>
            Create first subject &amp; topic
          </button>
        </div>
      ) : (
        <div className="subject-sections">
          {groupedSubjects.map((group) => {
            const isCollapsed = collapsedSubjects.has(group.key);
            return (
              <section
                key={group.key}
                className="glass-panel subject-section"
                aria-label={`Subject ${group.subject}`}
              >
                <div className="subject-section-head">
                  <button
                    type="button"
                    className="subject-toggle"
                    aria-expanded={!isCollapsed}
                    onClick={() => toggleSubject(group.key)}
                  >
                    <span
                      className={`subject-chevron${isCollapsed ? " is-collapsed" : ""}`}
                      aria-hidden="true"
                    >
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </span>
                    <h2 className="subject-title">{group.subject}</h2>
                  </button>

                  <div className="subject-meta">
                    <span className="pill mono">
                      {group.topics.length} {group.topics.length === 1 ? "topic" : "topics"}
                    </span>
                    <span className="pill mono">
                      {group.totalLogs} {group.totalLogs === 1 ? "session" : "sessions"}
                    </span>
                    <span className="pill mono">{formatDuration(group.totalMinutes)}</span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => openCreateForm(group.subject)}
                    >
                      + Add topic
                    </button>
                  </div>
                </div>

                {!isCollapsed && (
                  <div className="topics-subsection">
                    <span className="topics-subsection-label">Topics</span>
                    <div className="topic-grid">
                      {group.topics.map((topic) => (
                        <article key={topic.id} className="topic-card">
                          <div className="topic-card-head">
                            <h3 className="topic-title">{topic.name}</h3>
                            <span className="mono muted-sm">
                              {topic.lastStudiedOn
                                ? `Last ${topic.lastStudiedOn}`
                                : "No logs yet"}
                            </span>
                          </div>

                          <div className="topic-metrics">
                            <div>
                              <span className="metric-label">Sessions</span>
                              <span className="metric-inline mono">{topic.totalLogs}</span>
                            </div>
                            <div>
                              <span className="metric-label">Total time</span>
                              <span className="metric-inline mono">
                                {formatDuration(topic.totalMinutes)}
                              </span>
                            </div>
                          </div>

                          <div className="topic-card-actions">
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => onQuickLog(topic.id)}
                            >
                              Log session
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => openEditForm(topic)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm btn-danger-text"
                              onClick={() => {
                                setDeleteError(null);
                                setDeleteTarget(topic);
                              }}
                            >
                              Delete
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete topic?"
        description={
          deleteTarget
            ? `Delete "${deleteTarget.subject} — ${deleteTarget.name}"? All ${deleteTarget.totalLogs} study log(s) under this topic will also be removed.`
            : ""
        }
        confirmLabel="Delete topic"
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
