import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end smoke against the mock API (`e2e/mock-api.ts`). From any OS:
 *
 *   bun run e2e        (sh e2e/run.sh: Linux container with the matching browsers)
 *
 * In CI it runs in the Playwright image directly (`console-e2e` in ci.yml).
 */
const API = 8100;
const APP = 5180;

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  // One mock server holds the state, so tests take turns.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 25_000 },
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${APP}`, trace: "retain-on-failure", ...devices["Desktop Chrome"] },
  webServer: [
    { command: `node e2e/mock-api.ts`, url: `http://localhost:${API}/__mock`, env: { MOCK_PORT: String(API) }, reuseExistingServer: false },
    {
      // The production build by default, so split chunks load as they do live; E2E_DEV=1 for the dev server.
      command: process.env.E2E_DEV
        ? `node node_modules/vite/bin/vite.js --port ${APP} --strictPort`
        : `node node_modules/vite/bin/vite.js build && node node_modules/vite/bin/vite.js preview --port ${APP} --strictPort`,
      url: `http://localhost:${APP}`,
      env: { VITE_API_BASE_URL: `http://localhost:${API}` },
      reuseExistingServer: false,
    },
  ],
});

export { API };
