import { useMemo, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
  EASE_IOS,
  GlassCard,
  PageTransition,
  SpringButton,
  SuccessTick,
} from "./motionPrimitives";
import {
  SAMPLE_DASHBOARD,
  formatMinutes,
  type DashboardSnapshot,
} from "./sampleData";
import "./glass.css";

type PreviewTab = "dashboard" | "log" | "history" | "reports" | "settings";
type ViewState = "ready" | "loading" | "empty" | "error";

const TABS: { id: PreviewTab; label: string; icon: () => React.ReactNode }[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    icon: () => (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="7" height="7" rx="2" />
        <rect x="14" y="3" width="7" height="7" rx="2" />
        <rect x="14" y="14" width="7" height="7" rx="2" />
        <rect x="3" y="14" width="7" height="7" rx="2" />
      </svg>
    ),
  },
  {
    id: "log",
    label: "Log",
    icon: () => (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v8M8 12h8" />
      </svg>
    ),
  },
  {
    id: "history",
    label: "History",
    icon: () => (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="18" rx="3" />
        <path d="M16 2v4M8 2v4M3 10h18" />
      </svg>
    ),
  },
  {
    id: "reports",
    label: "Reports",
    icon: () => (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
      </svg>
    ),
  },
  {
    id: "settings",
    label: "Settings",
    icon: () => (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
    ),
  },
];

export interface DashboardPreviewProps {
  data?: DashboardSnapshot;
}

export function DashboardPreview({ data = SAMPLE_DASHBOARD }: DashboardPreviewProps) {
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light",
  );
  const [activeTab, setActiveTab] = useState<PreviewTab>("dashboard");
  const [viewState, setViewState] = useState<ViewState>("ready");
  const [completedIds, setCompletedIds] = useState<number[]>([]);
  const [savedBanner, setSavedBanner] = useState(false);

  const weeklyPercent = Math.min(
    100,
    Math.round((data.weeklyMinutes / data.weeklyGoalMinutes) * 100),
  );
  const remainingDue = data.dueToday.filter((item) => !completedIds.includes(item.id));
  const maxRevisions = useMemo(
    () => Math.max(1, ...data.weeklyActivity.map((p) => p.revisions)),
    [data.weeklyActivity],
  );
  const totalWeeklyRevisions = useMemo(
    () => data.weeklyActivity.reduce((sum, p) => sum + p.revisions, 0),
    [data.weeklyActivity],
  );

  function markRevised(id: number) {
    setCompletedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setSavedBanner(true);
    window.setTimeout(() => setSavedBanner(false), 1800);
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="ios-app" data-ios-theme={theme}>
        <div className="ios-shell">
          {/* Desktop Glass Sidebar */}
          <aside className="ios-sidebar" aria-label="Main navigation">
            <div>
              <div className="ios-brand">
                <div className="ios-brand-icon" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                    <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                    <path d="m9 10 2 2 4-4" />
                  </svg>
                </div>
                <span className="ios-brand-text">StudyTrack</span>
              </div>

              <nav className="ios-nav" style={{ marginTop: "1.35rem" }}>
                {TABS.map((tab) => (
                  <motion.button
                    key={tab.id}
                    type="button"
                    className="ios-nav-item"
                    aria-current={activeTab === tab.id ? "page" : undefined}
                    onClick={() => setActiveTab(tab.id)}
                    whileTap={{ scale: 0.96 }}
                  >
                    {tab.icon()}
                    <span>{tab.label}</span>
                  </motion.button>
                ))}
              </nav>
            </div>

            <div className="ios-sidebar-footer">
              <div className="ios-user-chip">
                <div className="ios-avatar" aria-hidden="true">
                  {data.greetingName.charAt(0).toUpperCase()}
                </div>
                <div>
                  <div className="ios-user-name">{data.greetingName}</div>
                  <div className="ios-user-sub">Sample preview</div>
                </div>
              </div>
              <SpringButton
                variant="glass"
                onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
              >
                {theme === "light" ? "Dark mode" : "Light mode"}
              </SpringButton>
            </div>
          </aside>

          {/* Main Workspace */}
          <main className="ios-main">
            <header className="ios-topbar">
              <div>
                <p className="ios-date">{data.dateLabel}</p>
                <h1 className="ios-greeting">
                  {activeTab === "dashboard"
                    ? `Good afternoon, ${data.greetingName}`
                    : TABS.find((t) => t.id === activeTab)?.label}
                </h1>
              </div>

              <div className="ios-topbar-actions">
                <SpringButton
                  variant="glass"
                  onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
                >
                  {theme === "light" ? "Dark" : "Light"}
                </SpringButton>
                <SpringButton
                  variant="primary"
                  onClick={() => {
                    setSavedBanner(true);
                    window.setTimeout(() => setSavedBanner(false), 1800);
                  }}
                >
                  + Log session
                </SpringButton>
              </div>
            </header>

            <AnimatePresence>
              {savedBanner && (
                <motion.div
                  className="ios-card"
                  style={{
                    padding: "0.75rem 1rem",
                    display: "flex",
                    alignItems: "center",
                    gap: "0.55rem",
                    color: "var(--ios-success)",
                    fontWeight: 600,
                    fontSize: "0.9rem",
                  }}
                  initial={{ opacity: 0, y: -10, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.98 }}
                  transition={{ duration: 0.22, ease: EASE_IOS }}
                  role="status"
                >
                  <SuccessTick />
                  <span>Revision saved</span>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence mode="wait">
              {activeTab !== "dashboard" ? (
                <PageTransition key={activeTab} pageKey={activeTab}>
                  <GlassCard className="ios-state-box">
                    <span className="ios-badge ios-badge-accent">Next screen</span>
                    <h3>{TABS.find((t) => t.id === activeTab)?.label} screen coming next</h3>
                    <p>
                      Review the Dashboard first. Once you approve the look and animations, I will build Login, Log session, History, Reports, and Settings in this same glass style.
                    </p>
                    <SpringButton variant="primary" onClick={() => setActiveTab("dashboard")}>
                      Back to Dashboard
                    </SpringButton>
                  </GlassCard>
                </PageTransition>
              ) : (
                <PageTransition key={`dash-${viewState}`} pageKey={`dash-${viewState}`}>
                  {viewState === "loading" && (
                    <div style={{ display: "grid", gap: "1rem" }}>
                      <div className="ios-kpi-grid">
                        {[0, 1, 2].map((i) => (
                          <GlassCard key={i} delay={i * 0.05}>
                            <div className="ios-skeleton" style={{ width: "45%", marginBottom: "0.7rem" }} />
                            <div className="ios-skeleton" style={{ width: "65%", height: "28px" }} />
                          </GlassCard>
                        ))}
                      </div>
                      <GlassCard delay={0.1}>
                        <div className="ios-skeleton" style={{ width: "35%", marginBottom: "1rem" }} />
                        <div className="ios-skeleton" style={{ height: "54px", marginBottom: "0.6rem" }} />
                        <div className="ios-skeleton" style={{ height: "54px" }} />
                      </GlassCard>
                    </div>
                  )}

                  {viewState === "empty" && (
                    <GlassCard className="ios-state-box">
                      <h3>No study sessions yet</h3>
                      <p>
                        Log your first topic to start your streak, see what is due today, and track weekly revisions.
                      </p>
                      <SpringButton variant="primary" onClick={() => setViewState("ready")}>
                        Load sample data
                      </SpringButton>
                    </GlassCard>
                  )}

                  {viewState === "error" && (
                    <GlassCard className="ios-state-box">
                      <span className="ios-badge" style={{ background: "var(--ios-danger-soft)", color: "var(--ios-danger)" }}>
                        Connection error
                      </span>
                      <h3>Couldn't load your dashboard</h3>
                      <p>Check your connection and try again. Your saved study logs are safe.</p>
                      <SpringButton variant="primary" onClick={() => setViewState("ready")}>
                        Retry
                      </SpringButton>
                    </GlassCard>
                  )}

                  {viewState === "ready" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
                      {/* KPI Cards */}
                      <section className="ios-kpi-grid" aria-label="Study summary">
                        <GlassCard delay={0} className="ios-kpi">
                          <span className="ios-kpi-label">Weekly study time</span>
                          <span className="ios-kpi-value">{formatMinutes(data.weeklyMinutes)}</span>
                          <div className="ios-progress-track" aria-hidden="true">
                            <motion.div
                              className="ios-progress-fill"
                              initial={{ scaleX: 0 }}
                              animate={{ scaleX: weeklyPercent / 100 }}
                              style={{ transformOrigin: "left" }}
                              transition={{ duration: 0.65, ease: EASE_IOS, delay: 0.15 }}
                            />
                          </div>
                          <span className="ios-kpi-sub">
                            {weeklyPercent}% of {formatMinutes(data.weeklyGoalMinutes)} weekly goal
                          </span>
                        </GlassCard>

                        <GlassCard delay={0.06} className="ios-kpi">
                          <span className="ios-kpi-label">Streak</span>
                          <span className="ios-kpi-value">{data.streakDays} days</span>
                          <span className="ios-kpi-sub">Personal best: 14 days</span>
                        </GlassCard>

                        <GlassCard delay={0.12} className="ios-kpi">
                          <span className="ios-kpi-label">Due today</span>
                          <span className="ios-kpi-value">{remainingDue.length}</span>
                          <span className="ios-kpi-sub">
                            {completedIds.length > 0
                              ? `${completedIds.length} completed today`
                              : "Spaced repetition queue"}
                          </span>
                        </GlassCard>
                      </section>

                      {/* Main 2-column content */}
                      <div className="ios-dash-grid">
                        {/* Topics Due Today */}
                        <GlassCard delay={0.16}>
                          <div className="ios-card-head">
                            <h2 className="ios-card-title">Topics due today</h2>
                            <span className={`ios-badge ${remainingDue.length === 0 ? "ios-badge-success" : "ios-badge-accent"}`}>
                              {remainingDue.length === 0 ? "All caught up" : `${remainingDue.length} left`}
                            </span>
                          </div>

                          <div className="ios-due-list">
                            {data.dueToday.map((item) => {
                              const done = completedIds.includes(item.id);
                              return (
                                <motion.div
                                  key={item.id}
                                  layout
                                  className="ios-due-row"
                                  style={{ opacity: done ? 0.68 : 1 }}
                                >
                                  <div className="ios-due-left">
                                    <span
                                      className="ios-dot"
                                      style={{ background: item.color }}
                                      aria-hidden="true"
                                    />
                                    <div>
                                      <p
                                        className="ios-due-topic"
                                        style={{
                                          textDecoration: done ? "line-through" : "none",
                                        }}
                                      >
                                        {item.topic}
                                      </p>
                                      <div className="ios-due-meta">
                                        <span>{item.subject}</span>
                                        <span>·</span>
                                        <span className={`ios-badge ${item.status === "overdue" && !done ? "ios-badge-warn" : "ios-badge-accent"}`}>
                                          {done ? "Revised" : `${item.intervalDays}d · ${item.dueLabel}`}
                                        </span>
                                      </div>
                                    </div>
                                  </div>

                                  <SpringButton
                                    variant={done ? "ghost" : "glass"}
                                    className={`ios-btn-sm ${done ? "ios-btn-done" : ""}`}
                                    onClick={() => markRevised(item.id)}
                                    disabled={done}
                                  >
                                    {done ? (
                                      <>
                                        <SuccessTick size={15} /> Done
                                      </>
                                    ) : (
                                      "Mark revised"
                                    )}
                                  </SpringButton>
                                </motion.div>
                              );
                            })}
                          </div>
                        </GlassCard>

                        {/* Revision Chart */}
                        <GlassCard delay={0.22}>
                          <div className="ios-card-head">
                            <h2 className="ios-card-title">Revisions this week</h2>
                            <span className="ios-badge ios-badge-accent">
                              {totalWeeklyRevisions} total
                            </span>
                          </div>

                          <div className="ios-chart" role="img" aria-label="Weekly revision bar chart from Monday to Sunday">
                            {data.weeklyActivity.map((point, idx) => {
                              const ratio = point.revisions / maxRevisions;
                              return (
                                <div key={point.day} className="ios-bar-col">
                                  <span className="ios-bar-count">{point.revisions}</span>
                                  <div className="ios-bar-track">
                                    <motion.div
                                      className="ios-bar-fill"
                                      style={{ height: `${Math.max(12, Math.round(ratio * 100))}%` }}
                                      initial={{ scaleY: 0 }}
                                      animate={{ scaleY: 1 }}
                                      transition={{
                                        duration: 0.45,
                                        delay: 0.2 + idx * 0.045,
                                        ease: EASE_IOS,
                                      }}
                                    />
                                  </div>
                                  <span className="ios-bar-day">{point.day}</span>
                                </div>
                              );
                            })}
                          </div>

                          <p className="ios-chart-note">
                            Most active day: <strong>Thursday</strong> (5 revisions · 1h 35m).
                          </p>
                        </GlassCard>
                      </div>
                    </div>
                  )}
                </PageTransition>
              )}
            </AnimatePresence>

            {/* Preview State Switcher */}
            <div className="ios-state-bar">
              <span>Preview state</span>
              <div className="ios-segmented" role="group" aria-label="Dashboard state preview">
                {(["ready", "loading", "empty", "error"] as ViewState[]).map((state) => (
                  <button
                    key={state}
                    type="button"
                    className="ios-seg-btn"
                    aria-pressed={viewState === state}
                    onClick={() => {
                      setActiveTab("dashboard");
                      setViewState(state);
                    }}
                  >
                    {state[0].toUpperCase() + state.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          </main>
        </div>

        {/* Floating Glass Tab Bar (Phones) */}
        <nav className="ios-tabbar" aria-label="Mobile navigation">
          {TABS.map((tab) => (
            <motion.button
              key={tab.id}
              type="button"
              className="ios-tab-btn"
              aria-current={activeTab === tab.id ? "page" : undefined}
              onClick={() => setActiveTab(tab.id)}
              whileTap={{ scale: 0.92 }}
            >
              {tab.icon()}
              <span>{tab.label}</span>
            </motion.button>
          ))}
        </nav>
      </div>
    </MotionConfig>
  );
}
