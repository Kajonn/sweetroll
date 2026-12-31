import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createTestDatabase } from "../../../server/src/testing/database.ts";

// The rewrite's own server with the built web client and a database that is
// gone when it stops. Browser tests run against it, as people do.

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const server = at("../../../server/src/");
const media = mkdtempSync(join(tmpdir(), "sweetroll-media-"));
const database = await createTestDatabase({ initialize: false });

const env = {
  ...process.env,
  DATABASE_URL: database.url,
  AUTHORITATIVE_ROLL_SECRET: "browser-tests-browser-tests-1234",
  HOST: "127.0.0.1",
  PORT: process.argv[2],
  LOG_LEVEL: "warn",
  SWEETROLL_WEB_DIR: at("../../dist/tested"),
  SWEETROLL_MEDIA_DIR: media,
  SWEETROLL_IMAGE_SCANNING: "false",
  SWEETROLL_PHYSICAL_DICE: "true",
  // Each test has an address of its own, and with it its own request budget.
  TRUSTED_PROXY_CIDRS: "127.0.0.1",
};
const run = (file: string) => spawn(process.execPath, [server + file], { env, stdio: ["ignore", 1, 2] });

await new Promise<void>((resolve, reject) => {
  run("db-init.ts").once("exit", (code) => (code === 0 ? resolve() : reject(new Error(`db-init: ${code}`))));
});
const app = run("main.ts");
const stop = () => app.kill("SIGTERM");
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
app.once("exit", async (code) => {
  await database.drop();
  rmSync(media, { recursive: true, force: true });
  process.exit(code ?? 0);
});
