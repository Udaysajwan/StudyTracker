import { defineConfig, devices } from "@playwright/test";
import { exportJWK, generateKeyPair } from "jose";

const E2E_PORT = 4173;
const E2E_BASE_URL = `http://127.0.0.1:${E2E_PORT}`;
const E2E_KID = "studytrack-e2e-rs256-1";

if (!process.env.STUDYTRACK_E2E_PUBLIC_JWKS || !process.env.STUDYTRACK_E2E_PRIVATE_JWK) {
  const { publicKey, privateKey } = await generateKeyPair("RS256", {
    extractable: true,
  });
  const publicJwk = await exportJWK(publicKey);
  const privateJwk = await exportJWK(privateKey);

  publicJwk.kid = E2E_KID;
  publicJwk.use = "sig";
  publicJwk.alg = "RS256";
  privateJwk.kid = E2E_KID;
  privateJwk.use = "sig";
  privateJwk.alg = "RS256";

  process.env.STUDYTRACK_E2E_KID = E2E_KID;
  process.env.STUDYTRACK_E2E_PUBLIC_JWKS = JSON.stringify({ keys: [publicJwk] });
  process.env.STUDYTRACK_E2E_PRIVATE_JWK = JSON.stringify(privateJwk);
}

export default defineConfig({
  testDir: "./tests-e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: {
    timeout: 8_000,
  },
  use: {
    baseURL: E2E_BASE_URL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `npx wrangler d1 migrations apply DB --local && npx vite --host 127.0.0.1 --port ${E2E_PORT} --strictPort`,
    url: `${E2E_BASE_URL}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      ...process.env,
      VITE_TEST_AUTH_ENABLED: "true",
      CLOUDFLARE_INCLUDE_PROCESS_ENV: "true",
      ALLOW_TEST_JWKS: "true",
      AUTH_TEST_JWKS: process.env.STUDYTRACK_E2E_PUBLIC_JWKS ?? "",
    },
  },
});
