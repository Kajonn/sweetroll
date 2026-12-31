import { randomUUID } from "node:crypto";
import { compileDocument, compileExtensionDocument } from "@sweetroll/rules/authoring";
import { d20Document, derivedTemplateDocument } from "@sweetroll/rules/fixtures";
import type {
  ExtensionDocumentV1,
  ExtensionPackageV1,
  SystemDocumentV1,
  SystemPackageV1,
} from "@sweetroll/rules/package";
import type { Queryable } from "../platform/database.ts";

// Rows for tests that need a published system without going through the API.

export async function insertSystem(
  tx: Queryable,
  system: { ownerId: string | null; access?: string; lifecycle?: string; baseSystemId?: string },
): Promise<string> {
  const id = randomUUID();
  await tx.query(
    `INSERT INTO systems (id, kind, base_system_id, owner_id, name, access, lifecycle, created_at, updated_at)
     VALUES ($1, $2, $3, $4, 'Test rules', $5, $6, now(), now())`,
    [
      id,
      system.baseSystemId === undefined ? "system" : "extension",
      system.baseSystemId ?? null,
      system.ownerId,
      system.access ?? "private",
      system.lifecycle ?? "active",
    ],
  );
  return id;
}

export function compiledPackage(
  systemId: string,
  document: SystemDocumentV1 = d20Document,
  semanticVersion = "1.0.0",
): SystemPackageV1 {
  const compiled = compileDocument(document, { systemId, versionId: randomUUID(), semanticVersion });
  if (!compiled.ok) throw new Error(compiled.diagnostics[0]?.message);
  return compiled.value;
}

/** An extension with one item. */
export const packDocument: ExtensionDocumentV1 = {
  schemaVersion: "2.0",
  metadata: { name: "Test pack", description: "", language: "en" },
  expressions: [],
  templates: [{ id: "frost_pack_cloak", kind: "item", label: "Frost cloak", fields: [], grantedActions: [] }],
};

export function compiledExtension(
  extensionId: string,
  base: SystemPackageV1,
  document: ExtensionDocumentV1 = packDocument,
): ExtensionPackageV1 {
  const compiled = compileExtensionDocument(document, base, {
    extensionId,
    versionId: randomUUID(),
    semanticVersion: "1.0.0",
  });
  if (!compiled.ok) throw new Error(compiled.diagnostics[0]?.message);
  return compiled.value.package;
}

export async function insertVersion(
  tx: Queryable,
  systemId: string,
  pkg: SystemPackageV1 | ExtensionPackageV1,
  options: { checksum?: string; baseVersionId?: string } = {},
): Promise<string> {
  await tx.query(
    `INSERT INTO system_versions (id, system_id, semantic_version, checksum, package, base_version_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())`,
    [
      pkg.versionId,
      systemId,
      pkg.semanticVersion,
      options.checksum ?? pkg.integrity.checksum,
      JSON.stringify(pkg),
      options.baseVersionId ?? null,
    ],
  );
  return pkg.versionId;
}

/** The rules of `derivedTemplateDocument` with one field more. */
export function withLuck(): SystemDocumentV1 {
  const document = derivedTemplateDocument();
  const luck = { kind: "integer", id: "luck", label: "Luck", default: 3, min: 0, max: 9, step: 1 } as const;
  document.entities[0]?.fields.push({ ...luck, required: true });
  return document;
}

/** The rules of `derivedTemplateDocument` for much stronger characters. */
export function forTheStrong(): SystemDocumentV1 {
  const document = derivedTemplateDocument();
  const ability = document.entities[0]?.fields.find(({ id }) => id === "ability");
  if (ability?.kind === "integer") Object.assign(ability, { min: 15, default: 16 });
  return document;
}
