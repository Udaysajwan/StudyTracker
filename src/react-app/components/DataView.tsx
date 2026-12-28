import { useId, useState, type ChangeEvent, type FormEvent } from "react";
import type { AuthUser } from "../../shared/types";
import { MAX_IMPORT_BODY_BYTES } from "../../shared/validation";
import { ApiError, apiDownload, apiPost } from "../lib/api";
import { ConfirmDialog } from "./ConfirmDialog";

interface DataViewProps {
  user: AuthUser;
  userEmail: string | null;
  topicCount: number;
  onImported: () => Promise<void>;
  onSignOut: () => void;
  signingOut: boolean;
}

interface ImportResponse {
  importedTopics: number;
  importedLogs: number;
  skippedTopics: number;
  mode: "merge" | "replace";
}

export function DataView({
  user,
  userEmail,
  topicCount,
  onImported,
  onSignOut,
  signingOut,
}: DataViewProps) {
  const fileInputId = useId();
  const jsonInputId = useId();

  const [exportBusy, setExportBusy] = useState<"csv" | "json" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [jsonText, setJsonText] = useState("");
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const [confirmReplaceOpen, setConfirmReplaceOpen] = useState(false);

  async function handleDownload(format: "csv" | "json") {
    setExportError(null);
    setExportBusy(format);
    try {
      const response = await apiDownload(`/api/export?format=${format}`);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      try {
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download =
          format === "csv" ? "studytrack-export.csv" : "studytrack-export.json";
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Failed to export data.");
    } finally {
      setExportBusy(null);
    }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    setImportError(null);
    setImportSuccess(null);
    const file = event.target.files?.[0];
    if (!file) return;

    if (file.size > MAX_IMPORT_BODY_BYTES) {
      setImportError("Selected file exceeds the 1 MB import limit.");
      return;
    }

    try {
      const text = await file.text();
      setJsonText(text);
    } catch {
      setImportError("Could not read the selected file.");
    }
  }

  async function executeImport() {
    setImportError(null);
    setImportSuccess(null);

    if (new TextEncoder().encode(jsonText).byteLength > MAX_IMPORT_BODY_BYTES) {
      setImportError("Import JSON exceeds the 1 MB size limit.");
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      setImportError("Invalid JSON syntax. Check the pasted or uploaded backup.");
      return;
    }

    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      setImportError("Backup JSON must be an object.");
      return;
    }

    setImportBusy(true);
    try {
      const payload = {
        ...(parsed as Record<string, unknown>),
        mode: importMode,
      };
      const result = await apiPost<ImportResponse>("/api/import", payload);
      setImportSuccess(
        `Imported ${result.importedTopics} topic(s) and ${result.importedLogs} log(s) (${result.mode} mode${result.skippedTopics > 0 ? `, ${result.skippedTopics} existing topic(s) reused` : ""}).`,
      );
      setConfirmReplaceOpen(false);
      await onImported();
    } catch (err) {
      setImportError(
        err instanceof ApiError ? err.message : "Failed to import backup JSON.",
      );
    } finally {
      setImportBusy(false);
    }
  }

  function handleImportSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setImportError(null);
    setImportSuccess(null);

    if (!jsonText.trim()) {
      setImportError("Choose a JSON backup file or paste backup JSON first.");
      return;
    }

    if (importMode === "replace") {
      setConfirmReplaceOpen(true);
      return;
    }

    void executeImport();
  }

  return (
    <section className="view-reveal stack-lg">
      <div className="view-header">
        <div>
          <h1 className="view-title">Backup and account</h1>
          <p className="view-subtitle">
            Download spreadsheet-safe CSV logs, export full JSON backups, or restore data into your account.
          </p>
        </div>
      </div>

      <div className="data-grid">
        <article className="glass-panel panel-card stack-md">
          <div>
            <h2>Export your data</h2>
            <p>
              CSV exports include one row per study or revision log with formula neutralization. JSON exports preserve all {topicCount} topic(s) and logs for full restore.
            </p>
          </div>

          {exportError && (
            <div className="banner banner-error" role="alert">
              {exportError}
            </div>
          )}

          <div className="inline-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleDownload("csv")}
              disabled={exportBusy !== null}
            >
              {exportBusy === "csv" ? "Preparing CSV…" : "Download CSV"}
            </button>

            <button
              type="button"
              className="btn"
              onClick={() => void handleDownload("json")}
              disabled={exportBusy !== null}
            >
              {exportBusy === "json" ? "Preparing JSON…" : "Download JSON"}
            </button>
          </div>
        </article>

        <article className="glass-panel panel-card stack-md">
          <div>
            <h2>Account session</h2>
            <p>
              {user.isGuest
                ? "You are exploring an isolated guest sandbox. Guest accounts and their records are automatically purged after 24 hours."
                : "Your topics and study logs are isolated to your authenticated Firebase account."}
            </p>
          </div>

          <dl className="due-meta">
            <div>
              <dt>Account type</dt>
              <dd>{user.isGuest ? "Guest sandbox" : "Personal"}</dd>
            </div>
            <div>
              <dt>Identity</dt>
              <dd className="mono">{user.isGuest ? "Anonymous" : (userEmail ?? user.id)}</dd>
            </div>
            <div>
              <dt>User ID</dt>
              <dd className="mono">{user.id}</dd>
            </div>
            <div>
              <dt>Topics tracked</dt>
              <dd className="mono">{topicCount}</dd>
            </div>
          </dl>

          <div className="inline-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onSignOut}
              disabled={signingOut}
            >
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </article>
      </div>

      <form className="glass-panel panel-card stack-md" onSubmit={handleImportSubmit}>
        <div>
          <h2>Restore from JSON backup</h2>
          <p>
            Upload or paste a <code className="mono">version: 1</code> StudyTrack JSON export (up to 1 MB, 500 topics, 5,000 logs).
          </p>
        </div>

        {importError && (
          <div className="banner banner-error" role="alert">
            {importError}
          </div>
        )}

        {importSuccess && (
          <div className="banner banner-success" role="status">
            {importSuccess}
          </div>
        )}

        <div className="field-row">
          <div className="field">
            <label className="field-label" htmlFor={fileInputId}>
              Upload JSON file
            </label>
            <input
              id={fileInputId}
              type="file"
              accept="application/json,.json"
              className="text-input file-input"
              onChange={(e) => void handleFileChange(e)}
              disabled={importBusy}
            />
          </div>

          <div className="field">
            <span className="field-label">Import mode</span>
            <div className="segmented" role="group" aria-label="Import mode">
              <button
                type="button"
                className="segmented-btn"
                aria-pressed={importMode === "merge"}
                onClick={() => setImportMode("merge")}
                disabled={importBusy}
              >
                Merge
              </button>
              <button
                type="button"
                className="segmented-btn"
                aria-pressed={importMode === "replace"}
                onClick={() => setImportMode("replace")}
                disabled={importBusy}
              >
                Replace
              </button>
            </div>
          </div>
        </div>

        <div className="field">
          <label className="field-label" htmlFor={jsonInputId}>
            Backup JSON
          </label>
          <textarea
            id={jsonInputId}
            className="text-input textarea-input mono"
            rows={7}
            placeholder='{"version": 1, "topics": [...], "logs": [...]}'
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            disabled={importBusy}
          />
        </div>

        <div className="inline-actions">
          <button type="submit" className="btn btn-primary" disabled={importBusy}>
            {importBusy
              ? "Importing…"
              : importMode === "replace"
                ? "Replace & import"
                : "Merge & import"}
          </button>
          {jsonText.length > 0 && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setJsonText("");
                setImportError(null);
                setImportSuccess(null);
              }}
              disabled={importBusy}
            >
              Clear
            </button>
          )}
        </div>
      </form>

      <ConfirmDialog
        open={confirmReplaceOpen}
        title="Replace existing data?"
        description="Replace mode deletes all of your current topics and study logs before importing this backup. This cannot be undone."
        confirmLabel="Replace & import"
        busy={importBusy}
        error={importError}
        onConfirm={executeImport}
        onCancel={() => {
          if (!importBusy) {
            setConfirmReplaceOpen(false);
          }
        }}
      />
    </section>
  );
}
