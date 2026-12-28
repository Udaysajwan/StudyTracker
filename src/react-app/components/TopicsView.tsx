import { useId, useMemo, useState, type CSSProperties, type FormEvent } from "react";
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

const BOOK_COLORS = [
  "#4f46e5",
  "#0891b2",
  "#059669",
  "#d97706",
  "#be123c",
  "#7c3aed",
] as const;

function getBookColor(index: number): string {
  return BOOK_COLORS[index % BOOK_COLORS.length];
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

  const [openSubjectKey, setOpenSubjectKey] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingTopic, setEditingTopic] = useState<TopicWithStats | null>(null);
  const [subject, setSubject] = useState("");
  const [name, setName] = useState("");
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<TopicWithStats | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const subjectGroups = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        subject: string;
        topics: TopicWithStats[];
        totalLogs: number;
        totalMinutes: number;
        lastStudiedOn: string | null;
      }
    >();

    for (const topic of topics) {
      const key = topic.subject.toLowerCase();
      let group = groups.get(key);
      if (!group) {
        group = {
          key,
          subject: topic.subject,
          topics: [],
          totalLogs: 0,
          totalMinutes: 0,
          lastStudiedOn: null,
        };
        groups.set(key, group);
      }
      group.topics.push(topic);
      group.totalLogs += topic.totalLogs;
      group.totalMinutes += topic.totalMinutes;
      if (
        topic.lastStudiedOn &&
        (!group.lastStudiedOn || topic.lastStudiedOn > group.lastStudiedOn)
      ) {
        group.lastStudiedOn = topic.lastStudiedOn;
      }
    }

    return Array.from(groups.values())
      .sort((a, b) => a.subject.localeCompare(b.subject))
      .map((group, idx) => ({
        ...group,
        color: getBookColor(idx),
      }));
  }, [topics]);

  const subjects = useMemo(
    () => subjectGroups.map((g) => g.subject),
    [subjectGroups],
  );

  const activeGroup = useMemo(() => {
    if (!openSubjectKey) return null;
    return subjectGroups.find((g) => g.key === openSubjectKey) ?? null;
  }, [openSubjectKey, subjectGroups]);

  function openCreateForm(presetSubject?: string) {
    setEditingTopic(null);
    setSubject(presetSubject ?? activeGroup?.subject ?? "");
    setName("");
    setFormError(null);
    setFormOpen(true);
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
      if (!editingTopic && openSubjectKey) {
        setOpenSubjectKey(trimmedSubject.toLowerCase());
      }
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
          <h1 className="view-title">
            {activeGroup ? activeGroup.subject : "Subjects"}
          </h1>
          <p className="view-subtitle">
            {activeGroup
              ? `${activeGroup.topics.length} ${activeGroup.topics.length === 1 ? "topic" : "topics"} inside this subject book.`
              : "Open a subject book to view and manage its topics."}
          </p>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={() => openCreateForm()}
        >
          {activeGroup ? "+ Add topic" : "+ New subject"}
        </button>
      </div>

      {formOpen && (
        <form className="glass-panel panel-card stack-md view-reveal" onSubmit={handleFormSubmit}>
          <div className="modal-header">
            <h2>{editingTopic ? "Edit topic" : activeGroup ? "Add topic" : "New subject & first topic"}</h2>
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

      {loading && topics.length === 0 ? (
        <div className="glass-panel panel-card">
          <p>Loading subjects…</p>
        </div>
      ) : subjectGroups.length === 0 ? (
        <div className="glass-panel empty-state">
          <h2>No subjects yet</h2>
          <p>
            Create your first subject book and topic to start logging study and revision sessions.
          </p>
          <button type="button" className="btn btn-primary" onClick={() => openCreateForm()}>
            Create first subject
          </button>
        </div>
      ) : activeGroup ? (
        <div className="stack-md view-reveal" key={activeGroup.key}>
          <div className="subject-detail-head">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setOpenSubjectKey(null)}
            >
              ← All subjects
            </button>

            <div className="subject-meta">
              <span
                className="subject-spine-dot"
                style={{ "--book-accent": activeGroup.color } as CSSProperties}
                aria-hidden="true"
              />
              <span className="pill mono">
                {activeGroup.totalLogs} {activeGroup.totalLogs === 1 ? "session" : "sessions"}
              </span>
              <span className="pill mono">{formatDuration(activeGroup.totalMinutes)}</span>
            </div>
          </div>

          <div className="glass-panel subject-section">
            <span className="topics-subsection-label">Topics</span>
            <div className="topic-grid">
              {activeGroup.topics.map((topic) => (
                <article key={topic.id} className="topic-card">
                  <div className="topic-card-head">
                    <h2 className="topic-title">{topic.name}</h2>
                    <span className="mono muted-sm">
                      {topic.lastStudiedOn ? `Last ${topic.lastStudiedOn}` : "No logs yet"}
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
        </div>
      ) : (
        <div className="subject-shelf view-reveal">
          {subjectGroups.map((group) => (
            <button
              key={group.key}
              type="button"
              className="subject-book"
              style={{ "--book-accent": group.color } as CSSProperties}
              onClick={() => setOpenSubjectKey(group.key)}
            >
              <div>
                <h2 className="subject-book-title">{group.subject}</h2>
              </div>

              <div className="subject-book-meta">
                <span className="mono">
                  {group.topics.length} {group.topics.length === 1 ? "topic" : "topics"}
                </span>
                <span className="mono">
                  {group.totalLogs} {group.totalLogs === 1 ? "session" : "sessions"} ·{" "}
                  {formatDuration(group.totalMinutes)}
                </span>
                {group.lastStudiedOn && (
                  <span className="mono">Last {group.lastStudiedOn}</span>
                )}
              </div>

              <span className="subject-book-cta">Open book →</span>
            </button>
          ))}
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
