# StudyTrack

StudyTrack is an online study and spaced-repetition revision tracker with per-account data isolation, built on a free-tier single-Worker architecture:

```
React + Vite + Chart.js  ──▶  Firebase Auth (ID Token)  ──▶  Cloudflare Worker (Hono + jose)  ──▶  Cloudflare D1 (SQLite)
```

The same Cloudflare Worker serves the built React SPA assets and handles `/api/*` endpoints with zero CORS configuration.

---

## Key Features

- **Authentication & Guest Sandbox**: Email/Password, Google sign-in, and an isolated Anonymous Guest mode that seeds sample topics and logs on first session and is automatically cleaned up after 24 hours by a daily Cron Trigger (`0 0 * * *`).
- **Spaced-Repetition Due Queue (`Asia/Kolkata`)**: Tracks intervals at **1, 3, 7, and 21 days** from first study, advancing to the next interval from each actual revision date and repeating every 21 days thereafter.
- **Topics & History**: Create, edit, filter, and delete subjects/topics and study/revision logs (`1..1440` minutes), with daily/range history in IST (`YYYY-MM-DD`).
- **Progress Reports**: Chart.js weekly (Monday-start), monthly, and yearly revision/study bar charts plus summary KPIs.
- **Backup & Restore**: Spreadsheet-safe CSV export (with formula-injection neutralization), full JSON export (`version: 1`), and atomic JSON import (`merge` or `replace` mode) protected by Cloudflare Rate Limiting bindings.

---

## Prerequisites

- **Node.js** 20+ and **npm**
- A **Firebase** project (free Spark plan) for authentication
- A **Cloudflare** account (free Workers & D1 tier) for deployment

---

## Local Development Setup

1. **Install dependencies**:
   ```sh
   npm install
   ```

2. **Create client environment file** (`.env.local` from `.env.example`):
   ```sh
   cp .env.example .env.local
   ```
   Fill in your Firebase Web App credentials:
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_APP_ID`
   - Keep `VITE_TEST_AUTH_ENABLED=false` for normal development.

3. **Create local Worker variables** (`.dev.vars` from `.dev.vars.example`):
   ```sh
   cp .dev.vars.example .dev.vars
   ```
   Set `FIREBASE_PROJECT_ID` to match your Firebase project ID (and keep `ALLOW_TEST_JWKS=false` outside local test runs).

4. **Apply D1 database migrations locally**:
   ```sh
   npm run db:migrate:local
   ```

5. **Start the local full-stack dev server** (Vite + Cloudflare Vite plugin + local Miniflare D1):
   ```sh
   npm run dev
   ```

---

## Firebase Authentication Setup

1. In the [Firebase Console](https://console.firebase.google.com/), create a new project (or select an existing one).
2. Navigate to **Build → Authentication → Sign-in method** and enable:
   - **Email/Password**
   - **Google**
   - **Anonymous** (powers "Try as Guest")
3. Under **Authentication → Settings → Authorized domains**, add:
   - `localhost` / `127.0.0.1` for local development
   - Your deployed `*.workers.dev` or custom domain for production
4. Register a **Web App** in **Project settings → General**, copy its `apiKey`, `authDomain`, `projectId`, and `appId` into `.env.local`, and set `FIREBASE_PROJECT_ID` in `.dev.vars` and `wrangler.jsonc`.

---

## Cloudflare Setup & Deployment

1. **Authenticate Wrangler**:
   ```sh
   npx wrangler login
   ```

2. **Create the remote D1 database**:
   ```sh
   npx wrangler d1 create studytrack-db
   ```
   Update `d1_databases[0].database_id` in `wrangler.jsonc` with the returned UUID, and update `vars.FIREBASE_PROJECT_ID` in `wrangler.jsonc` to your Firebase project ID.

3. **Regenerate Worker binding types** after any `wrangler.jsonc` change:
   ```sh
   npm run cf-typegen
   ```

4. **Apply migrations to the remote D1 database**:
   ```sh
   npx wrangler d1 migrations apply DB --remote
   ```

5. **Build and deploy**:
   ```sh
   npm run deploy
   ```

### Rate Limiting & Daily Guest Cleanup Cron

`wrangler.jsonc` configures:
- **Rate Limits (`ratelimits`)**: `API_RATE_LIMITER` (`120` requests / `60s` per user) and `IMPORT_RATE_LIMITER` (`5` requests / `60s` per user on `POST /api/import`).
- **Cron Trigger (`triggers.crons`)**: `0 0 * * *` runs `scheduled()` daily at `00:00 UTC` (`src/worker/scheduled/cleanupGuests.ts`) to delete guest `users` rows older than 24 hours (`ON DELETE CASCADE` removes their `topics` and `study_logs`).

---

## Backup & Restore

- **In-App Backup (Data tab)**:
  - **Download CSV**: Exports all study logs (`subject,topic,studied_on,type,minutes`) with RFC 4180 quoting and spreadsheet formula neutralization (`=`, `+`, `-`, `@`, `\t`, `\r`).
  - **Download JSON**: Exports a `version: 1` backup preserving empty-log topics and all logs.
  - **Restore JSON**: Supports **Merge** (keeps existing topics and appends imported logs) and **Replace** (clears existing account data before atomic restore) up to 1 MB / 500 topics / 5,000 logs.
- **Database-Level D1 Backup**:
  ```sh
  npx wrangler d1 export studytrack-db --remote --output=backup.sql
  ```

---

## Automated Testing & Verification

- **Typecheck** (React app, Worker, shared modules, and test suite):
  ```sh
  npm run typecheck
  npx tsc -p tsconfig.test.json --noEmit
  ```
- **Production build**:
  ```sh
  npm run build
  ```
- **Worker + D1 integration & domain tests** (`vitest` + `@cloudflare/vitest-plugin` in `workerd`):
  ```sh
  npm test
  ```
- **Playwright responsive UI verification** (`375x812` mobile & `1280x800` desktop, dark & light themes):
  ```sh
  npm run test:e2e
  ```
  Note: `playwright.config.ts` launches Vite + Worker locally with an ephemeral `RS256` test keypair (`ALLOW_TEST_JWKS=true`, `VITE_TEST_AUTH_ENABLED=true`). If you have a `.dev.vars` file locally, ensure it does not override `ALLOW_TEST_JWKS` to `false` while running `npm run test:e2e`.
