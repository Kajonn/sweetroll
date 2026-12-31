import { defineConfig } from "@playwright/test";

// Next to a server that someone has running already.
const STORIES_PORT = Number(process.env.SWEETROLL_TEST_PORT ?? 4840);
const APP_PORT = STORIES_PORT + 10;
// Another build of Chromium than the one that Playwright downloads.
const executablePath = process.env.SWEETROLL_CHROMIUM;
// A server that runs already, such as the container image or a deployment. The
// tests of the app then use that one, and those that need a deployment run too.
const address = process.env.SWEETROLL_APP_URL;
const isHere = address !== undefined && new URL(address).hostname === "localhost";
const chromium = {
  launchOptions: {
    ...(executablePath !== undefined && { executablePath }),
    // Without this the browser refuses the worker of a server with a certificate of its own.
    ...(isHere && { args: ["--ignore-certificate-errors"] }),
  },
};

// Firefox and WebKit need a download, so they are only here when they are asked
// for. They run what depends most on the browser: its storage, locks, streams
// and arithmetic, how the components are drawn, and one whole journey.
const others = (["firefox", "webkit"] as const).filter((name) => name === process.env.SWEETROLL_BROWSER);

// Only the servers of the projects that this run is for.
const asked = process.argv.filter((argument) => argument.startsWith("--project="));
const runs = (project: string) =>
  asked.length === 0 || asked.some((argument) => argument.startsWith(`--project=${project}`));

const stories = { testDir: "tests/stories", use: { baseURL: `http://127.0.0.1:${STORIES_PORT}` } };
const app = {
  testDir: "tests/app",
  use: { baseURL: address ?? `http://127.0.0.1:${APP_PORT}`, ignoreHTTPSErrors: isHere },
};

export default defineConfig({
  testDir: "tests",
  outputDir: "test-results",
  snapshotPathTemplate: "{testDir}/../pictures/{arg}{ext}",
  fullyParallel: true,
  forbidOnly: process.env.CI !== undefined,
  // A test that needs a second try hides a fault, so there is none.
  retries: 0,
  reporter: [["list"]],
  timeout: 20_000,
  use: {
    actionTimeout: 5_000,
    trace: "retain-on-failure",
  },
  projects: [
    { ...stories, name: "stories", use: { ...stories.use, ...chromium } },
    { ...app, name: "app", use: { ...app.use, ...chromium } },
    ...(address === undefined
      ? []
      : [{ ...app, name: "deployed", testDir: "tests/deployed", use: { ...app.use, ...chromium } }]),
    ...others.flatMap((browserName) => [
      { ...stories, name: `stories-${browserName}`, use: { ...stories.use, browserName } },
      {
        ...app,
        name: `app-${browserName}`,
        use: { ...app.use, browserName },
        testMatch: /\/(sync|journey|adventure)\.spec\.ts$/,
      },
    ]),
  ],
  webServer: [
    runs("stories") && {
      command: `npx vite build --mode stories --logLevel warn && npx vite preview --mode stories --host 127.0.0.1 --port ${STORIES_PORT} --bypass-lock`,
      url: `http://127.0.0.1:${STORIES_PORT}/stories.html`,
      reuseExistingServer: false,
    },
    address === undefined &&
      runs("app") && {
        command: `npx vite build --outDir dist/tested --logLevel warn && node tests/support/serve.ts ${APP_PORT}`,
        url: `http://127.0.0.1:${APP_PORT}/health/ready`,
        reuseExistingServer: false,
        gracefulShutdown: { signal: "SIGTERM" as const, timeout: 5_000 },
      },
  ].filter((server) => server !== false),
});
