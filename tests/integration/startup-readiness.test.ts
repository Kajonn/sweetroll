import { randomUUID } from "node:crypto";

import { Client, Pool } from "pg";
import pino from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { seedReferenceTemplatesOnStart } from "../../src/bootstrap/startup-seed.js";
import { initializeDatabase } from "../../src/platform/initialize-database.js";
import { seedReferenceTemplates } from "../../src/systems/implementation/persistence/index.js";
import { buildHttpApp } from "../../src/transport/http/app.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
const describeWithDatabase = databaseUrl === undefined ? describe.skip : describe;

// Review of PR #108: with the best-effort seed, an HTTP process started
// against a reachable but empty database logged the missing table and then
// reported ready, because readiness only ran `SELECT 1`.
describeWithDatabase("HTTP startup against a reachable database without the schema", () => {
  const schema = `startup_readiness_${randomUUID().replaceAll("-", "")}`;
  let pool: Pool;

  beforeAll(async () => {
    const admin = new Client({ connectionString: databaseUrl });
    await admin.connect();
    await admin.query(`CREATE SCHEMA ${schema}`);
    await admin.end();
    pool = new Pool({
      connectionString: databaseUrl,
      max: 2,
      onConnect: async (client) => {
        await client.query(`SET search_path TO ${schema}`);
      },
    });
  });

  afterAll(async () => {
    await pool?.end();
    const admin = new Client({ connectionString: databaseUrl });
    await admin.connect();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  });

  it("stops startup, reports not ready, and becomes ready once db:init has run", async () => {
    const app = buildHttpApp({ logger: pino({ enabled: false }), pool, authHook: async () => {} });
    try {
      const notReady = await app.inject({ method: "GET", url: "/health/ready" });
      expect(notReady.statusCode).toBe(503);
      expect(notReady.json()).toEqual({ status: "unavailable" });

      await expect(
        seedReferenceTemplatesOnStart(() => seedReferenceTemplates(pool), { info: () => {}, warn: () => {} }),
      ).rejects.toMatchObject({ code: "42P01" });

      const client = new Client({ connectionString: databaseUrl });
      await client.connect();
      try {
        await client.query(`SET search_path TO ${schema}`);
        await initializeDatabase(client);
      } finally {
        await client.end();
      }

      await expect(
        seedReferenceTemplatesOnStart(() => seedReferenceTemplates(pool), { info: () => {}, warn: () => {} }),
      ).resolves.toBeUndefined();
      const ready = await app.inject({ method: "GET", url: "/health/ready" });
      expect(ready.statusCode).toBe(200);
      expect(ready.json()).toEqual({ status: "ok" });
    } finally {
      await app.close();
    }
  });
});
