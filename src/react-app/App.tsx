import { useCallback, useEffect, useState } from "react";
import { getTodayInKolkata } from "../shared/date";
import type {
  AuthUser,
  LogType,
  StudyLogWithTopic,
  TopicWithStats,
} from "../shared/types";
import { AuthView } from "./components/AuthView";
import { DataView } from "./components/DataView";
import { DueView } from "./components/DueView";
import { GlassShell, type AppTab } from "./components/GlassShell";
import { HistoryView } from "./components/HistoryView";
import { LogModal } from "./components/LogModal";
import { ReportsView } from "./components/ReportsView";
import { TopicsView } from "./components/TopicsView";
import { ApiError, apiGet, apiPost } from "./lib/api";
import {
  onAuthStateChanged,
  signOutUser,
  type ClientAuthUser,
} from "./lib/firebase";

type ThemeOverride = "system" | "light" | "dark";

interface SessionResponse {
  user: AuthUser;
  created: boolean;
  seeded: boolean;
}

interface LogModalState {
  open: boolean;
  editingLog: StudyLogWithTopic | null;
  defaultTopicId?: number;
  defaultType?: LogType;
  defaultDate?: string;
}

const THEME_STORAGE_KEY = "studytrack-theme";

function getInitialThemeOverride(): ThemeOverride {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "light" || stored === "dark") {
      return stored;
    }
  } catch {
    // ignore storage errors
  }
  return "system";
}

function getSystemPrefersDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function applyThemeToDocument(override: ThemeOverride) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (override === "light" || override === "dark") {
    if (meta) meta.setAttribute("content", override);
    document.documentElement.dataset.theme = override;
  } else {
    if (meta) meta.setAttribute("content", "light dark");
    delete document.documentElement.dataset.theme;
  }
}

export default function App() {
  const [themeOverride, setThemeOverride] = useState<ThemeOverride>(getInitialThemeOverride);
  const [systemDark, setSystemDark] = useState<boolean>(getSystemPrefersDark);

  const [authReady, setAuthReady] = useState(false);
  const [clientUser, setClientUser] = useState<ClientAuthUser | null>(null);
  const [sessionState, setSessionState] = useState<SessionResponse | null>(null);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>("due");
  const [signingOut, setSigningOut] = useState(false);

  const [topics, setTopics] = useState<TopicWithStats[]>([]);
  const [topicsLoading, setTopicsLoading] = useState(false);
  const [topicsError, setTopicsError] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);

  const [logModal, setLogModal] = useState<LogModalState>({
    open: false,
    editingLog: null,
  });

  const resolvedTheme: "light" | "dark" =
    themeOverride === "system" ? (systemDark ? "dark" : "light") : themeOverride;

  useEffect(() => {
    applyThemeToDocument(themeOverride);
  }, [themeOverride]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handleMediaChange = (event: MediaQueryListEvent) => {
      setSystemDark(event.matches);
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === THEME_STORAGE_KEY) {
        setThemeOverride(getInitialThemeOverride());
      }
    };
    mq.addEventListener("change", handleMediaChange);
    window.addEventListener("storage", handleStorage);
    return () => {
      mq.removeEventListener("change", handleMediaChange);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const handleToggleTheme = useCallback(() => {
    const target: "light" | "dark" = resolvedTheme === "dark" ? "light" : "dark";
    const systemMatchesTarget = (systemDark ? "dark" : "light") === target;

    try {
      if (systemMatchesTarget) {
        localStorage.removeItem(THEME_STORAGE_KEY);
      } else {
        localStorage.setItem(THEME_STORAGE_KEY, target);
      }
    } catch {
      // ignore storage errors
    }
    setThemeOverride(systemMatchesTarget ? "system" : target);
  }, [resolvedTheme, systemDark]);

  const loadTopics = useCallback(async () => {
    setTopicsLoading(true);
    setTopicsError(null);
    try {
      const data = await apiGet<{ topics: TopicWithStats[] }>("/api/topics");
      setTopics(data.topics);
    } catch (err) {
      setTopicsError(err instanceof ApiError ? err.message : "Failed to load topics.");
    } finally {
      setTopicsLoading(false);
    }
  }, []);

  const refreshWorkspace = useCallback(async () => {
    await loadTopics();
    setDataVersion((v) => v + 1);
  }, [loadTopics]);

  const initializeSession = useCallback(async () => {
    setSessionLoading(true);
    setSessionError(null);
    try {
      const data = await apiPost<SessionResponse>("/api/session", {});
      setSessionState(data);
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : "Unable to initialize your StudyTrack session.";
      setSessionError(message);
      setSessionState(null);
    } finally {
      setSessionLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged((user) => {
      setClientUser(user);
      setAuthReady(true);
      if (!user) {
        setSessionState(null);
        setSessionError(null);
        setTopics([]);
        setLogModal({ open: false, editingLog: null });
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (clientUser) {
      void initializeSession();
    }
  }, [clientUser, initializeSession]);

  useEffect(() => {
    if (sessionState) {
      void loadTopics();
    }
  }, [sessionState, loadTopics]);

  const handleSelectTab = useCallback((tab: AppTab) => {
    setActiveTab(tab);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0 });
    }
  }, []);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOutUser();
    } finally {
      setSigningOut(false);
    }
  }

  if (!authReady || (clientUser && sessionLoading && !sessionState)) {
    return (
      <main className="loading-screen">
        <div className="glass-panel loading-card">
          <span className="brand-name">StudyTrack</span>
          <p className="view-subtitle">
            {authReady ? "Preparing your study workspace…" : "Checking authentication…"}
          </p>
        </div>
      </main>
    );
  }

  if (!clientUser) {
    return (
      <AuthView
        resolvedTheme={resolvedTheme}
        onToggleTheme={handleToggleTheme}
        sessionError={sessionError}
      />
    );
  }

  if (!sessionState) {
    return (
      <main className="loading-screen">
        <div className="glass-panel loading-card">
          <span className="brand-name">StudyTrack</span>
          <div className="banner banner-error" role="alert">
            {sessionError ?? "Unable to initialize your StudyTrack session."}
          </div>
          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void initializeSession()}
            >
              Retry session
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => void handleSignOut()}
              disabled={signingOut}
            >
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </div>
      </main>
    );
  }

  function renderMainContent(activeUser: AuthUser, email: string | null) {
    if (activeTab === "due") {
      return (
        <DueView
          refreshVersion={dataVersion}
          onMarkRevised={(topicId) =>
            setLogModal({
              open: true,
              editingLog: null,
              defaultTopicId: topicId,
              defaultType: "revision",
              defaultDate: getTodayInKolkata(),
            })
          }
          onOpenLogSession={() =>
            setLogModal({
              open: true,
              editingLog: null,
            })
          }
        />
      );
    }

    if (activeTab === "topics") {
      return (
        <TopicsView
          topics={topics}
          loading={topicsLoading}
          error={topicsError}
          onRefresh={refreshWorkspace}
          onQuickLog={(topicId) =>
            setLogModal({
              open: true,
              editingLog: null,
              defaultTopicId: topicId,
              defaultType: "study",
            })
          }
        />
      );
    }

    if (activeTab === "history") {
      return (
        <HistoryView
          topics={topics}
          refreshVersion={dataVersion}
          onEditLog={(log) =>
            setLogModal({
              open: true,
              editingLog: log,
            })
          }
          onAddLog={(defaultDate) =>
            setLogModal({
              open: true,
              editingLog: null,
              defaultDate,
            })
          }
          onMutated={refreshWorkspace}
        />
      );
    }

    if (activeTab === "reports") {
      return (
        <ReportsView
          refreshVersion={dataVersion}
          resolvedTheme={resolvedTheme}
        />
      );
    }

    return (
      <DataView
        user={activeUser}
        userEmail={email}
        topicCount={topics.length}
        onImported={refreshWorkspace}
        onSignOut={() => void handleSignOut()}
        signingOut={signingOut}
      />
    );
  }

  return (
    <>
      <GlassShell
        user={sessionState.user}
        userEmail={clientUser.email}
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        resolvedTheme={resolvedTheme}
        onToggleTheme={handleToggleTheme}
        onOpenLogSession={() =>
          setLogModal({
            open: true,
            editingLog: null,
          })
        }
        onSignOut={handleSignOut}
        signingOut={signingOut}
      >
        {renderMainContent(sessionState.user, clientUser.email)}
      </GlassShell>

      <LogModal
        open={logModal.open}
        topics={topics}
        editingLog={logModal.editingLog}
        defaultTopicId={logModal.defaultTopicId}
        defaultType={logModal.defaultType}
        defaultDate={logModal.defaultDate}
        onClose={() => setLogModal({ open: false, editingLog: null })}
        onSaved={() => void refreshWorkspace()}
        onGoToTopics={() => handleSelectTab("topics")}
      />
    </>
  );
}
