import { useState, type FormEvent } from "react";
import {
  isFirebaseConfigured,
  isTestAuthEnabled,
  signInAsGuest,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from "../lib/firebase";

interface AuthViewProps {
  resolvedTheme: "light" | "dark";
  onToggleTheme: () => void;
  sessionError: string | null;
}

type AuthMode = "signin" | "signup";

function mapFirebaseError(err: unknown): string {
  if (err && typeof err === "object" && "code" in err) {
    const code = String((err as { code?: unknown }).code);
    switch (code) {
      case "auth/invalid-credential":
      case "auth/wrong-password":
      case "auth/user-not-found":
        return "Email or password did not match an existing account.";
      case "auth/email-already-in-use":
        return "An account already exists with that email address.";
      case "auth/weak-password":
        return "Choose a password with at least 6 characters.";
      case "auth/invalid-email":
        return "Enter a valid email address.";
      case "auth/popup-closed-by-user":
        return "Google sign-in window was closed before completing.";
      case "auth/too-many-requests":
        return "Too many attempts. Wait a moment and try again.";
      default:
        break;
    }
  }
  return err instanceof Error ? err.message : "Authentication failed. Try again.";
}

export function AuthView({ resolvedTheme, onToggleTheme, sessionError }: AuthViewProps) {
  const [mode, setMode] = useState<AuthMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busyAction, setBusyAction] = useState<"email" | "google" | "guest" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const firebaseReady = isFirebaseConfigured();
  const testAuthActive = isTestAuthEnabled();

  async function handleEmailSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusyAction("email");
    try {
      if (mode === "signin") {
        await signInWithEmail(email.trim(), password);
      } else {
        await signUpWithEmail(email.trim(), password);
      }
    } catch (err) {
      setError(mapFirebaseError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleGoogleSignIn() {
    setError(null);
    setBusyAction("google");
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(mapFirebaseError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleGuestSignIn() {
    setError(null);
    setBusyAction("guest");
    try {
      await signInAsGuest();
    } catch (err) {
      setError(mapFirebaseError(err));
    } finally {
      setBusyAction(null);
    }
  }

  const displayError = error ?? sessionError;

  return (
    <main className="auth-page">
      <section className="auth-shell view-reveal" aria-label="Sign in to StudyTrack">
        <div className="glass-panel auth-intro">
          <div>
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

            <h1 className="auth-heading">
              Keep study sessions and revisions on schedule
            </h1>
            <p className="auth-lead">
              Log what you studied, track spaced revisions at 1, 3, 7, and 21 days from each revision, and review weekly, monthly, and yearly progress in IST.
            </p>
          </div>

          <div className="glass-elevated guest-box">
            <div>
              <h2 className="guest-box-title">Explore with sample data</h2>
              <p className="guest-box-copy">
                Starts an isolated guest sandbox preloaded with sample topics and revision history. Guest records are removed automatically after 24 hours.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={handleGuestSignIn}
              disabled={!firebaseReady || busyAction !== null}
            >
              {busyAction === "guest" ? "Starting guest sandbox…" : "Try as Guest (Sample Data)"}
            </button>
          </div>
        </div>

        <div className="glass-panel auth-card">
          <div className="auth-toolbar">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onToggleTheme}
              aria-label={
                resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme"
              }
            >
              {resolvedTheme === "dark" ? "Light theme" : "Dark theme"}
            </button>
          </div>

          {!firebaseReady && (
            <div className="banner banner-warning" role="status">
              <strong>Firebase configuration required.</strong> Add{" "}
              <code className="mono">VITE_FIREBASE_API_KEY</code>,{" "}
              <code className="mono">VITE_FIREBASE_AUTH_DOMAIN</code>,{" "}
              <code className="mono">VITE_FIREBASE_PROJECT_ID</code>, and{" "}
              <code className="mono">VITE_FIREBASE_APP_ID</code> to{" "}
              <code className="mono">.env</code> to enable live sign-in.
              {testAuthActive ? " Local test-auth seam is enabled." : ""}
            </div>
          )}

          {displayError && (
            <div className="banner banner-error" role="alert">
              {displayError}
            </div>
          )}

          <div className="segmented" role="group" aria-label="Authentication mode">
            <button
              type="button"
              className="segmented-btn"
              aria-pressed={mode === "signin"}
              onClick={() => {
                setMode("signin");
                setError(null);
              }}
            >
              Sign in
            </button>
            <button
              type="button"
              className="segmented-btn"
              aria-pressed={mode === "signup"}
              onClick={() => {
                setMode("signup");
                setError(null);
              }}
            >
              Create account
            </button>
          </div>

          <form className="auth-form" onSubmit={handleEmailSubmit}>
            <div className="field">
              <label className="field-label" htmlFor="auth-email">
                Email address
              </label>
              <input
                id="auth-email"
                name="email"
                type="email"
                className="text-input"
                autoComplete="username"
                spellCheck={false}
                enterKeyHint="next"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                disabled={!firebaseReady || busyAction !== null}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="auth-password">
                Password
              </label>
              <div className="input-row">
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  className="text-input text-input-password"
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  enterKeyHint="done"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={!firebaseReady || busyAction !== null}
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-block"
              disabled={!firebaseReady || busyAction !== null}
            >
              {busyAction === "email"
                ? mode === "signin"
                  ? "Signing in…"
                  : "Creating account…"
                : mode === "signin"
                  ? "Sign in"
                  : "Create account"}
            </button>
          </form>

          <div className="divider">or</div>

          <button
            type="button"
            className="btn btn-block"
            onClick={handleGoogleSignIn}
            disabled={!firebaseReady || busyAction !== null}
          >
            {busyAction === "google" ? "Connecting to Google…" : "Continue with Google"}
          </button>
        </div>
      </section>
    </main>
  );
}
