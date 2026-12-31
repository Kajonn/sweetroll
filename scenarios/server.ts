import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { TestProject } from "vitest/node";
import { createTestDatabase, hasTestDatabase } from "../apps/server/src/testing/database.ts";

declare module "vitest" {
  export interface ProvidedContext {
    /** Not there without a server or a database, and then the scenarios are skipped. */
    server: string | undefined;
  }
}

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  probe.close();
  await once(probe, "close");
  if (address === null || typeof address === "string") throw new Error("There is no free port.");
  return address.port;
}

async function answers(url: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (
      await fetch(url).then(
        ({ ok }) => ok,
        () => false,
      )
    )
      return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`${url} does not answer.`);
}

/** Names the server for the scenarios: one that runs already, or one of their own with a new database. */
export default async function setup({ provide }: TestProject): Promise<(() => Promise<void>) | undefined> {
  const given = process.env.SWEETROLL_SCENARIO_BASE_URL?.replace(/\/$/, "");
  if (given !== undefined || !hasTestDatabase) {
    provide("server", given);
    return undefined;
  }
  const database = await createTestDatabase({ initialize: false });
  const media = await mkdtemp(join(tmpdir(), "sweetroll-scenarios-"));
  const port = await freePort();
  const env = {
    ...process.env,
    NODE_ENV: "development",
    DATABASE_URL: database.url,
    AUTHORITATIVE_ROLL_SECRET: "scenarios-scenarios-scenarios-1234",
    HOST: "127.0.0.1",
    PORT: String(port),
    LOG_LEVEL: "warn",
    SWEETROLL_MEDIA_DIR: media,
    SWEETROLL_IMAGE_SCANNING: "false",
    SWEETROLL_PHYSICAL_DICE: "true",
    // Each scenario has an address of its own, and with it its own limits.
    TRUSTED_PROXY_CIDRS: "127.0.0.1",
  };
  const run = (file: string) => {
    const path = fileURLToPath(new URL(`../apps/server/src/${file}`, import.meta.url));
    return spawn(process.execPath, [path], { env, stdio: ["ignore", "inherit", "inherit"] });
  };
  await once(run("db-init.ts"), "exit");
  const app = run("main.ts");
  const ended = once(app, "exit");
  const stop = async () => {
    app.kill("SIGTERM");
    await ended;
    await database.drop();
    await rm(media, { recursive: true, force: true });
  };
  const server = `http://127.0.0.1:${port}`;
  try {
    await answers(`${server}/health/ready`);
  } catch (error) {
    await stop();
    throw error;
  }
  provide("server", server);
  return stop;
}
