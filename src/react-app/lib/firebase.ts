import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged as firebaseOnAuthStateChanged,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";

export interface ClientAuthUser {
  uid: string;
  isAnonymous: boolean;
  email: string | null;
  displayName: string | null;
}

export interface TestAuthSession {
  idToken: string;
  userId: string;
  isGuest: boolean;
}

declare global {
  interface Window {
    __studytrackTestAuth?: TestAuthSession | null;
  }
}

const TEST_AUTH_STORAGE_KEYS = ["studytrack_test_auth", "__studytrackTestAuth"] as const;

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim() ?? "",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() ?? "",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() ?? "",
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() ?? "",
};

const PLACEHOLDER_VALUES = new Set([
  "your-firebase-api-key",
  "your-project-id.firebaseapp.com",
  "studytrack-placeholder",
  "1:000000000000:web:placeholder",
]);

export function isFirebaseConfigured(): boolean {
  const values = [
    firebaseConfig.apiKey,
    firebaseConfig.authDomain,
    firebaseConfig.projectId,
    firebaseConfig.appId,
  ];
  return values.every((val) => val.length > 0 && !PLACEHOLDER_VALUES.has(val));
}

export function isTestAuthEnabled(): boolean {
  return import.meta.env.VITE_TEST_AUTH_ENABLED === "true";
}

function readTestAuthSession(): TestAuthSession | null {
  if (!isTestAuthEnabled() || typeof window === "undefined") {
    return null;
  }
  const direct = window.__studytrackTestAuth;
  if (direct && typeof direct.idToken === "string" && typeof direct.userId === "string") {
    return {
      idToken: direct.idToken,
      userId: direct.userId,
      isGuest: Boolean(direct.isGuest),
    };
  }
  try {
    for (const key of TEST_AUTH_STORAGE_KEYS) {
      const raw = window.sessionStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<TestAuthSession>;
      if (typeof parsed.idToken === "string" && typeof parsed.userId === "string") {
        return {
          idToken: parsed.idToken,
          userId: parsed.userId,
          isGuest: Boolean(parsed.isGuest),
        };
      }
    }
  } catch {
    return null;
  }
  return null;
}

const testAuthListeners = new Set<(user: ClientAuthUser | null) => void>();

function toClientUserFromTest(session: TestAuthSession): ClientAuthUser {
  return {
    uid: session.userId,
    isAnonymous: session.isGuest,
    email: null,
    displayName: session.isGuest ? "Guest (Test)" : "Test User",
  };
}

function toClientUser(user: User): ClientAuthUser {
  return {
    uid: user.uid,
    isAnonymous: user.isAnonymous,
    email: user.email,
    displayName: user.displayName,
  };
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;

function getFirebaseAuth(): Auth {
  if (!isFirebaseConfigured()) {
    throw new Error(
      "Firebase authentication is not configured. Set VITE_FIREBASE_* variables in .env.",
    );
  }
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  }
  if (!cachedAuth) {
    cachedAuth = getAuth(cachedApp);
  }
  return cachedAuth;
}

export async function signInWithEmail(
  email: string,
  password: string,
): Promise<ClientAuthUser> {
  const auth = getFirebaseAuth();
  const cred = await signInWithEmailAndPassword(auth, email, password);
  return toClientUser(cred.user);
}

export async function signUpWithEmail(
  email: string,
  password: string,
): Promise<ClientAuthUser> {
  const auth = getFirebaseAuth();
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  return toClientUser(cred.user);
}

export async function signInWithGoogle(): Promise<ClientAuthUser> {
  const auth = getFirebaseAuth();
  const provider = new GoogleAuthProvider();
  const cred = await signInWithPopup(auth, provider);
  return toClientUser(cred.user);
}

export async function signInAsGuest(): Promise<ClientAuthUser> {
  const auth = getFirebaseAuth();
  const cred = await signInAnonymously(auth);
  return toClientUser(cred.user);
}

export async function signOutUser(): Promise<void> {
  if (isTestAuthEnabled() && typeof window !== "undefined") {
    window.__studytrackTestAuth = null;
    try {
      for (const key of TEST_AUTH_STORAGE_KEYS) {
        window.sessionStorage.removeItem(key);
      }
    } catch {
      // ignore storage errors
    }
    for (const listener of testAuthListeners) {
      listener(null);
    }
  }

  if (isFirebaseConfigured()) {
    const auth = getFirebaseAuth();
    await signOut(auth);
  }
}

export function onAuthStateChanged(
  callback: (user: ClientAuthUser | null) => void,
): () => void {
  const testSession = readTestAuthSession();
  if (testSession) {
    testAuthListeners.add(callback);
    queueMicrotask(() => callback(toClientUserFromTest(testSession)));
    return () => {
      testAuthListeners.delete(callback);
    };
  }

  if (!isFirebaseConfigured()) {
    queueMicrotask(() => callback(null));
    return () => {};
  }

  const auth = getFirebaseAuth();
  return firebaseOnAuthStateChanged(auth, (user) => {
    callback(user ? toClientUser(user) : null);
  });
}

export async function getIdToken(forceRefresh = false): Promise<string | null> {
  const testSession = readTestAuthSession();
  if (testSession) {
    return testSession.idToken;
  }

  if (!isFirebaseConfigured()) {
    return null;
  }

  const auth = getFirebaseAuth();
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return null;
  }
  return currentUser.getIdToken(forceRefresh);
}
