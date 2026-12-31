import { randomBytes } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, hasTestDatabase, insertUser, type TestDatabase } from "../testing/database.ts";
import { compiledPackage, insertSystem, insertVersion } from "../testing/systems.ts";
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

      // A published package is final for the server, and leaves only with its system.
      const owner = await insertUser(database.pool);
      const systemId = await insertSystem(runtime, { ownerId: owner });
      const versionId = await insertVersion(runtime, systemId, compiledPackage(systemId));
      for (const forbidden of [
        "UPDATE system_versions SET package = '{}'",
        "UPDATE system_versions SET release_notes = 'changed'",
        "DELETE FROM system_versions",
      ]) {
        await expect(runtime.query(forbidden)).rejects.toMatchObject({ code: "42501" });
      }
      await runtime.query("UPDATE system_versions SET lifecycle = 'deprecated' WHERE id = $1", [versionId]);
      await runtime.query("DELETE FROM systems WHERE id = $1", [systemId]);
      expect((await runtime.query("SELECT id FROM system_versions")).rows).toEqual([]);
    } finally {
      await runtime.end();
    }
  });

  it("protects published packages from the schema's owner too, and a base system from deletion", async () => {
    const { pool } = database;
    const owner = await insertUser(pool);
    const systemId = await insertSystem(pool, { ownerId: owner });
    const versionId = await insertVersion(pool, systemId, compiledPackage(systemId));
    const change = "UPDATE system_versions SET package = '{}' WHERE id = $1";
    await expect(pool.query(change, [versionId])).rejects.toThrow("cannot change");
    const remove = "DELETE FROM system_versions WHERE id = $1";
    await expect(pool.query(remove, [versionId])).rejects.toThrow("cannot be deleted");

    const extensionId = await insertSystem(pool, { ownerId: owner, baseSystemId: systemId });
    const removeSystem = "DELETE FROM systems WHERE id = $1";
    await expect(pool.query(removeSystem, [systemId])).rejects.toMatchObject({ code: "23503" });
    await pool.query(removeSystem, [extensionId]);
    await pool.query(removeSystem, [systemId]);
    expect((await pool.query("SELECT id FROM system_versions WHERE id = $1", [versionId])).rows).toEqual([]);
  });
});
