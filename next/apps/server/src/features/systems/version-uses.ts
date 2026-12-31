import type { Composition } from "@sweetroll/contracts";
import type { Queryable } from "../../platform/database.ts";

const TABLES = {
  character: { table: "character_versions", column: "character_id" },
  campaign: { table: "campaign_versions", column: "campaign_id" },
} as const;

/**
 * Records every version that something's rules name, now or before their last
 * change, so that none of them can be deleted.
 */
export async function writeVersionUses(
  tx: Queryable,
  user: keyof typeof TABLES,
  id: string,
  compositions: readonly (Composition | null)[],
): Promise<void> {
  const { table, column } = TABLES[user];
  const versions = compositions.flatMap((composition) =>
    composition === null
      ? []
      : [composition.systemVersionId, ...composition.extensions.map(({ versionId }) => versionId)],
  );
  await tx.query(`DELETE FROM ${table} WHERE ${column} = $1 AND version_id <> ALL($2)`, [id, versions]);
  await tx.query(
    `INSERT INTO ${table} (${column}, version_id) SELECT DISTINCT $1::uuid, unnest($2::uuid[])
     ON CONFLICT DO NOTHING`,
    [id, versions],
  );
}
