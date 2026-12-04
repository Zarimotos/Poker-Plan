import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./.cache/playwright",
  timeout: 120_000,
  expect: { timeout: 12_000 },
  workers: 1,
  reporter: "line",
  use: {
    baseURL: process.env.POKER_T1_FRONTEND ?? "http://localhost:5173",
    channel: process.env.POKER_T1_BROWSER ?? "msedge",
    viewport: { width: 1440, height: 1000 },
    actionTimeout: 15_000,
  },
});
