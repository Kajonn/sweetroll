import { defineConfig } from "@playwright/test";

// Next to a server that someone has running already.
const STORIES_PORT = Number(process.env.SWEETROLL_TEST_PORT ?? 4840);
const APP_PORT = STORIES_PORT + 10;
// Another build of Chromium than the one that Playwright downloads.
const executablePath = process.env.SWEETROLL_CHROMIUM;

// Only the servers of the projects that this run is for.
const asked = process.argv.filter((argument) => argument.startsWith("--project="));
const runs = (project: string) => asked.length === 0 || asked.includes(`--project=${project}`);

export default defineConfig({
  testDir: "tests",
  outputDir: "test-results",
  fullyParallel: true,
  forbidOnly: process.env.CI !== undefined,
  // A test that needs a second try hides a fault, so there is none.
  retries: 0,
  reporter: [["list"]],
  timeout: 20_000,
  use: {
    actionTimeout: 5_000,
    trace: "retain-on-failure",
    launchOptions: executablePath === undefined ? {} : { executablePath },
  },
  projects: [
    { name: "stories", testDir: "tests/stories", use: { baseURL: `http://127.0.0.1:${STORIES_PORT}` } },
    { name: "app", testDir: "tests/app", use: { baseURL: `http://127.0.0.1:${APP_PORT}` } },
  ],
  webServer: [
    runs("stories") && {
      command: `npx vite build --mode stories --logLevel warn && npx vite preview --mode stories --host 127.0.0.1 --port ${STORIES_PORT} --bypass-lock`,
      url: `http://127.0.0.1:${STORIES_PORT}/stories.html`,
      reuseExistingServer: false,
    },
    runs("app") && {
      command: `npx vite build --outDir dist/tested --logLevel warn && node tests/support/serve.ts ${APP_PORT}`,
      url: `http://127.0.0.1:${APP_PORT}/health/ready`,
      reuseExistingServer: false,
      gracefulShutdown: { signal: "SIGTERM" as const, timeout: 5_000 },
    },
  ].filter((server) => server !== false),
});
