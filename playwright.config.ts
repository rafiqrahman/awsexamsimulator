import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const e2eDbPath = path.resolve(__dirname, ".local-data", "e2e-test.db");
const e2eDbUrl = `file:${e2eDbPath.replace(/\\/g, "/")}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  timeout: 60000,
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "npx tsx tests/e2e/prepare-db.ts && npx next dev -H 127.0.0.1 -p 3100",
    url: "http://127.0.0.1:3100/api/health",
    reuseExistingServer: false,
    timeout: 120000,
    env: {
      DATABASE_URL: e2eDbUrl,
      APP_DATA_DIR: "./.local-data",
      NODE_ENV: "development",
      MOCK_LLM_PROVIDERS: "true",
      NEXT_DIST_DIR: ".next-e2e",
    },
  },
});
