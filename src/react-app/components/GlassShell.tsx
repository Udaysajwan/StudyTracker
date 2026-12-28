import type { ReactNode } from "react";
import { getTodayInKolkata } from "../../shared/date";
import type { AuthUser } from "../../shared/types";

export type AppTab = "due" | "topics" | "history" | "reports" | "data";

interface NavItemConfig {
  id: AppTab;
  label: string;
  renderIcon: () => ReactNode;
}

const NAV_ITEMS: readonly NavItemConfig[] = [
  {
    id: "due",
    label: "Due",
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    ),
  },
  {
    id: "topics",
    label: "Subjects",
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      </svg>
    ),
  },
  {
    id: "history",
    label: "History",
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="18" rx="2" />
        <path d="M16 2v4M8 2v4M3 10h18" />
      </svg>
    ),
  },
  {
    id: "reports",
    label: "Reports",
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 3v18h18" />
        <path d="M7 16v-4M12 16V8M17 16v-7" />
      </svg>
    ),
  },
  {
    id: "data",
    label: "Data",
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3v12m0 0-4-4m4 4 4-4" />
        <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
      </svg>
    ),
  },
];

interface GlassShellProps {
  user: AuthUser;
  userEmail: string | null;
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  resolvedTheme: "light" | "dark";
  onToggleTheme: () => void;
  onOpenLogSession: () => void;
  onSignOut: () => void;
  signingOut: boolean;
  children: ReactNode;
}

export function GlassShell({
  user,
  userEmail,
  activeTab,
  onSelectTab,
  resolvedTheme,
  onToggleTheme,
  onOpenLogSession,
  onSignOut,
  signingOut,
  children,
}: GlassShellProps) {
  const todayIst = getTodayInKolkata();
  const accountTitle = user.isGuest ? "Guest sandbox" : "Personal account";
  const accountSubtitle = user.isGuest ? "Auto-cleared after 24h" : (userEmail ?? user.id);

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Workspace sidebar">
        <div className="sidebar-top">
          <div className="brand-row">
            <div className="brand-mark" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                <path d="m9 10 2 2 4-4" />
              </svg>
            </div>
            <span className="brand-name">StudyTrack</span>
          </div>

          <nav className="sidebar-nav" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="nav-item"
                aria-current={activeTab === item.id ? "page" : undefined}
                onClick={() => onSelectTab(item.id)}
              >
                {item.renderIcon()}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="sidebar-footer">
          <div className="account-summary">
            <span className="account-kind">{accountTitle}</span>
            <span className="account-sub" title={accountSubtitle}>
              {accountSubtitle}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-block"
            onClick={onSignOut}
            disabled={signingOut}
          >
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-left">
            <div className="mobile-brand">
              <div className="brand-mark" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                  <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                  <path d="m9 10 2 2 4-4" />
                </svg>
              </div>
              <span className="brand-name">StudyTrack</span>
            </div>

            <span className="pill mono" title="Current date in Asia/Kolkata">
              {todayIst} IST
            </span>

            {user.isGuest && (
              <span className="pill pill-guest">Guest 24h sandbox</span>
            )}
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onToggleTheme}
              aria-label={
                resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme"
              }
            >
              {resolvedTheme === "dark" ? "Light" : "Dark"}
            </button>

            <button
              type="button"
              className="btn btn-primary"
              onClick={onOpenLogSession}
            >
              + Log session
            </button>

            <button
              type="button"
              className="btn btn-ghost mobile-signout"
              onClick={onSignOut}
              disabled={signingOut}
            >
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </header>

        <main className="content-area">{children}</main>
      </div>

      <nav className="mobile-tabs" aria-label="Mobile navigation">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="mobile-tab"
            aria-current={activeTab === item.id ? "page" : undefined}
            onClick={() => onSelectTab(item.id)}
          >
            {item.renderIcon()}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
