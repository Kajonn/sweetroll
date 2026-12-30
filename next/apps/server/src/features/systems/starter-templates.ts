import { d6SuccessPoolPackage, d20Package, pbta2d6Package } from "@sweetroll/rules/fixtures";
import type { SystemPackageV1 } from "@sweetroll/rules/package";
import type { Queryable } from "../../platform/database.ts";

// Published systems that belong to nobody and that anyone may clone. A
// package names its own system and version, so these IDs come from it.

const STARTER_TEMPLATES: readonly { readonly name: string; readonly package: SystemPackageV1 }[] = [
  { name: "Template: d20", package: d20Package },
  { name: "Template: PbtA 2d6", package: pbta2d6Package },
  { name: "Template: d6 success pool", package: d6SuccessPoolPackage },
];

/** Adds the templates that are missing and leaves the others as they are. */
export async function seedStarterTemplates(tx: Queryable): Promise<void> {
  for (const { name, package: pkg } of STARTER_TEMPLATES) {
    await tx.query(
      `INSERT INTO systems (id, kind, owner_id, name, access, lifecycle, created_at, updated_at)
       VALUES ($1, 'system', NULL, $2, 'link', 'active', now(), now()) ON CONFLICT (id) DO NOTHING`,
      [pkg.systemId, name],
    );
    await tx.query(
      `INSERT INTO system_versions (id, system_id, semantic_version, checksum, package, release_notes, created_at)
       VALUES ($1, $2, $3, $4, $5, 'Template seed', now()) ON CONFLICT DO NOTHING`,
      [pkg.versionId, pkg.systemId, pkg.semanticVersion, pkg.integrity.checksum, JSON.stringify(pkg)],
    );
  }
}

export async function listStarterTemplates(tx: Queryable): Promise<{ versionId: string; name: string }[]> {
  const { rows } = await tx.query<{ versionId: string; name: string }>(
    `SELECT DISTINCT ON (s.id) v.id AS "versionId", s.name
     FROM systems s JOIN system_versions v ON v.system_id = s.id
     WHERE s.owner_id IS NULL AND s.kind = 'system' AND s.lifecycle = 'active' AND v.lifecycle = 'published'
     ORDER BY s.id, v.created_at DESC`,
  );
  return rows;
}
