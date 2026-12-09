import { defineConfig, devices } from "@playwright/test";

const port = 8790;

export default defineConfig({
  testDir: "./e2e",
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://localhost:${port}` },
  projects: [{ name: "firefox", use: { ...devices["Desktop Firefox"] } }],
  webServer: {
    command: "bun src/server/main.ts",
    env: { PORT: String(port), NODE_ENV: "production" },
    url: `http://localhost:${port}/health`,
    reuseExistingServer: !process.env.CI,
  },
});
