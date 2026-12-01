import type { PoolClient } from "pg";
import { describe, expect, it } from "vitest";

import { deleteUnreferencedAsset } from "./image-storage.js";

function client(isolation: string, statements: string[], deleted = true): PoolClient {
  return {
    query: async (text: string) => {
      statements.push(text);
      if (text.includes("current_setting('transaction_isolation')")) return { rows: [{ isolation }] };
      if (text.startsWith("DELETE")) return { rows: deleted ? [{ storage_key: "key" }] : [] };
      return { rows: [] };
    },
  } as unknown as PoolClient;
}

describe("deleteUnreferencedAsset", () => {
  it("refuses to release outside READ COMMITTED, before any reference check", async () => {
    const statements: string[] = [];
    await expect(deleteUnreferencedAsset(client("repeatable read", statements), "DELETE FROM assets", "asset-1"))
      .rejects.toThrow("Image asset release requires a READ COMMITTED transaction, not repeatable read.");
    expect(statements.some((text) => text.startsWith("DELETE"))).toBe(false);
  });

  it("locks the asset and then runs the reference-checked delete under READ COMMITTED", async () => {
    const statements: string[] = [];
    await expect(deleteUnreferencedAsset(client("read committed", statements), "DELETE FROM assets", "asset-1"))
      .resolves.toBe("key");
    expect(statements[0]).toContain("pg_advisory_xact_lock");
    expect(statements.indexOf("DELETE FROM assets")).toBeGreaterThan(0);
  });

  it("keeps the preparation when the asset is released", async () => {
    const statements: string[] = [];
    await expect(deleteUnreferencedAsset(client("read committed", statements), "DELETE FROM assets", "asset-1", "UPDATE links"))
      .resolves.toBe("key");
    expect(statements.slice(-4)).toEqual(["SAVEPOINT release_image_asset", "UPDATE links", "DELETE FROM assets", "RELEASE SAVEPOINT release_image_asset"]);
  });

  it("undoes the preparation when another reference keeps the asset", async () => {
    const statements: string[] = [];
    await expect(deleteUnreferencedAsset(client("read committed", statements, false), "DELETE FROM assets", "asset-1", "UPDATE links"))
      .resolves.toBeNull();
    expect(statements.slice(-3)).toEqual(["DELETE FROM assets", "ROLLBACK TO SAVEPOINT release_image_asset", "RELEASE SAVEPOINT release_image_asset"]);
  });
});
