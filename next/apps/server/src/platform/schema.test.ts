import { randomBytes } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../testing/database.ts";
import { initializeDatabase, isSchemaReady } from "./schema.ts";

describe.skipIf(!hasTestDatabase)("initializeDatabase", () => {
  let database: TestDatabase;
  const role = `sweetroll_runtime_${randomBytes(4).toString("hex")}`;
  const password = randomBytes(12).toString("hex");

  beforeAll(async () => {
    database = await createTestDatabase({ initialize: false });
    await database.pool.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}'`);
  });
  afterAll(async () => {
    await database?.drop();
    const admin = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
    await admin.connect();
    await admin.query(`DROP ROLE IF EXISTS ${role}`);
    await admin.end();
  });

  it("applies the baseline once and grants the runtime role row access only", async () => {
    const client = await database.pool.connect();
    try {
      expect(await isSchemaReady(client)).toBe(false);
      expect(await initializeDatabase(client, role)).toBe("created");
      expect(await initializeDatabase(client, role)).toBe("existing");
      expect(await isSchemaReady(client)).toBe(true);
    } finally {
      client.release();
    }

    const url = new URL(database.url);
    url.username = role;
    url.password = password;
    const runtime = new pg.Client({ connectionString: url.toString() });
    await runtime.connect();
    try {
      const rows = await runtime.query("SELECT baseline FROM schema_info");
      expect(rows.rows).toEqual([{ baseline: "next-v0" }]);
      await expect(runtime.query("DROP TABLE schema_info")).rejects.toMatchObject({ code: "42501" });
      await expect(runtime.query("CREATE TABLE intruder (id int)")).rejects.toMatchObject({ code: "42501" });
    } finally {
      await runtime.end();
    }
  });
});
