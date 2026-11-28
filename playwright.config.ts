import { defineConfig, devices } from "@playwright/test";

/**
 * E2E. `public` specs need no auth backend. `auth-flow` specs need a running
 * Supabase stack (E2E_SUPABASE=1) — they run in CI job `supabase-e2e`.
 * PW_CHROMIUM_PATH lets a pre-installed browser be used (local sandbox).
 */
const port = Number(process.env.E2E_PORT ?? 3200);
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: /.*\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${port}`,
    trace: "off",
    screenshot: "only-on-failure",
    launchOptions: executablePath ? { executablePath } : {},
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], channel: undefined } }],
  webServer: {
    command: `pnpm start -p ${port}`,
    url: `http://localhost:${port}/en`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      RATE_LIMIT_DISABLED: process.env.RATE_LIMIT_DISABLED ?? "1",
    },
  },
});
