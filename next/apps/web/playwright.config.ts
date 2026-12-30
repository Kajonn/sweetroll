import { defineConfig } from "@playwright/test";

// Next to a server that someone has running already.
const STORIES_PORT = 4840;
// Another build of Chromium than the one that Playwright downloads.
const executablePath = process.env.SWEETROLL_CHROMIUM;

export default defineConfig({
  testDir: "tests",
  outputDir: "test-results",
  fullyParallel: true,
  forbidOnly: process.env.CI !== undefined,
  // A test that needs a second try hides a fault, so there is none.
  retries: 0,
  reporter: [["list"]],
  use: {
    trace: "retain-on-failure",
    launchOptions: executablePath === undefined ? {} : { executablePath },
  },
  projects: [
    { name: "stories", testDir: "tests/stories", use: { baseURL: `http://127.0.0.1:${STORIES_PORT}` } },
  ],
  webServer: [
    {
      command: `npx vite build --mode stories --logLevel warn && npx vite preview --mode stories --host 127.0.0.1 --port ${STORIES_PORT} --bypass-lock`,
      url: `http://127.0.0.1:${STORIES_PORT}/stories.html`,
      reuseExistingServer: false,
    },
  ],
});
