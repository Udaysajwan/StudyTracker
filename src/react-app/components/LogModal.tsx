import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { getTodayInKolkata } from "../../shared/date";
import type { LogType, StudyLogWithTopic, TopicWithStats } from "../../shared/types";
import { MAX_MINUTES, MIN_MINUTES } from "../../shared/validation";
import { ApiError, apiPost, apiPut } from "../lib/api";

interface LogModalProps {
  open: boolean;
  topics: TopicWithStats[];
  editingLog: StudyLogWithTopic | null;
  defaultTopicId?: number;
  defaultType?: LogType;
  defaultDate?: string;
  onClose: () => void;
  onSaved: () => void;
  onGoToTopics: () => void;
}

const PRESET_MINUTES = [15, 25, 45, 60] as const;

export function LogModal({
  open,
  topics,
  editingLog,
  defaultTopicId,
  defaultType = "study",
  defaultDate,
  onClose,
  onSaved,
  onGoToTopics,
}: LogModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const topicInputId = useId();
  const dateInputId = useId();
  const minutesInputId = useId();

  const [topicId, setTopicId] = useState<string>("");
  const [studiedOn, setStudiedOn] = useState<string>(getTodayInKolkata());
  const [type, setType] = useState<LogType>("study");
  const [minutes, setMinutes] = useState<string>("30");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingLog) {
      setTopicId(String(editingLog.topicId));
      setStudiedOn(editingLog.studiedOn);
      setType(editingLog.type);
      setMinutes(String(editingLog.minutes));
    } else {
      const initialTopic =
        defaultTopicId && topics.some((t) => t.id === defaultTopicId)
          ? String(defaultTopicId)
          : topics[0]
            ? String(topics[0].id)
            : "";
      setTopicId(initialTopic);
      setStudiedOn(defaultDate ?? getTodayInKolkata());
      setType(defaultType);
      setMinutes("30");
    }
  }, [open, editingLog, defaultTopicId, defaultType, defaultDate, topics]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.returnValue = "";
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      if (open) {
        onClose();
      }
    };

    const handleCancel = (event: Event) => {
      if (busy) {
        event.preventDefault();
      }
    };

    dialog.addEventListener("close", handleClose);
    dialog.addEventListener("cancel", handleCancel);

    let cleanupFallback: (() => void) | undefined;
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e) && !busy) {
          dialog.close();
        }
      };
      dialog.addEventListener("pointerdown", onPointerDown);
      dialog.addEventListener("pointerup", onPointerUp);
      cleanupFallback = () => {
        dialog.removeEventListener("pointerdown", onPointerDown);
        dialog.removeEventListener("pointerup", onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("cancel", handleCancel);
      cleanupFallback?.();
    };
  }, [open, busy, onClose]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsedTopicId = Number(topicId);
    const parsedMinutes = Number(minutes);

    if (!Number.isSafeInteger(parsedTopicId) || parsedTopicId <= 0) {
      setError("Select a topic first.");
      return;
    }

    if (
      !Number.isSafeInteger(parsedMinutes) ||
      parsedMinutes < MIN_MINUTES ||
      parsedMinutes > MAX_MINUTES
    ) {
      setError(`Minutes must be a whole number between ${MIN_MINUTES} and ${MAX_MINUTES}.`);
      return;
    }

    setBusy(true);
    try {
      const payload = {
        topicId: parsedTopicId,
        studiedOn,
        type,
        minutes: parsedMinutes,
      };

      if (editingLog) {
        await apiPut(`/api/logs/${editingLog.id}`, payload);
      } else {
        await apiPost("/api/logs", payload);
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save study session.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="glass-modal"
      aria-labelledby={titleId}
      {...({ closedby: busy ? "none" : "any" } as Record<string, unknown>)}
    >
      <div className="modal-body">
        <div className="modal-header">
          <h1 id={titleId} className="modal-title">
            {editingLog ? "Edit study log" : "Log study session"}
          </h1>
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            disabled={busy}
            aria-label="Close dialog"
          >
            ✕
          </button>
        </div>

        {topics.length === 0 ? (
          <div className="modal-empty">
            <p className="modal-description">
              You need at least one topic before logging a study or revision session.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onClose();
                  onGoToTopics();
                }}
              >
                Create a topic
              </button>
            </div>
          </div>
        ) : (
          <form className="auth-form" onSubmit={handleSubmit}>
            {error && (
              <div className="banner banner-error" role="alert">
                {error}
              </div>
            )}

            <div className="field">
              <label className="field-label" htmlFor={topicInputId}>
                Topic
              </label>
              <select
                id={topicInputId}
                className="text-input"
                value={topicId}
                onChange={(e) => setTopicId(e.target.value)}
                required
                autoFocus
                disabled={busy}
              >
                {topics.map((topic) => (
                  <option key={topic.id} value={String(topic.id)}>
                    {topic.subject} — {topic.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-row">
              <div className="field">
                <label className="field-label" htmlFor={dateInputId}>
                  Date (IST)
                </label>
                <input
                  id={dateInputId}
                  type="date"
                  className="text-input mono"
                  min="2000-01-01"
                  max="2100-12-31"
                  required
                  value={studiedOn}
                  onChange={(e) => setStudiedOn(e.target.value)}
                  disabled={busy}
                />
              </div>

              <div className="field">
                <span className="field-label">Session type</span>
                <div className="segmented" role="group" aria-label="Session type">
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={type === "study"}
                    onClick={() => setType("study")}
                    disabled={busy}
                  >
                    Study
                  </button>
                  <button
                    type="button"
                    className="segmented-btn"
                    aria-pressed={type === "revision"}
                    onClick={() => setType("revision")}
                    disabled={busy}
                  >
                    Revision
                  </button>
                </div>
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor={minutesInputId}>
                Duration (minutes)
              </label>
              <input
                id={minutesInputId}
                type="number"
                className="text-input mono"
                inputMode="numeric"
                min={MIN_MINUTES}
                max={MAX_MINUTES}
                step={1}
                required
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                disabled={busy}
              />
              <div className="chip-row" aria-label="Quick duration presets">
                {PRESET_MINUTES.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className="chip mono"
                    aria-pressed={minutes === String(preset)}
                    onClick={() => setMinutes(String(preset))}
                    disabled={busy}
                  >
                    {preset}m
                  </button>
                ))}
              </div>
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={onClose}
                disabled={busy}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy
                  ? "Saving…"
                  : editingLog
                    ? "Save changes"
                    : "Save session"}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
