import type { CreationOptions } from "@sweetroll/contracts";
import type { CommandResult } from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { type After, pageOf } from "../../platform/pages.ts";
import { offeredExtensions, usableSystemVersion } from "../systems/composition.ts";
import { notFound } from "../systems/services.ts";
import { type CharacterServices, rulesFailure } from "./services.ts";

// Choosing the rules of a character: the versions a person may use, what a
// version offers, and the extensions that go with it.

export type CreationVersion = {
  readonly versionId: string;
  readonly systemId: string;
  readonly systemName: string;
  readonly semanticVersion: string;
  readonly createdAt: string;
};

/** Published versions of the person's own and of public systems, by name and then newest first. */
export async function listCreationVersions(
  tx: Queryable,
  principal: Principal,
  filter: {
    readonly q?: string | undefined;
    readonly systemId?: string | undefined;
    readonly latest?: boolean | undefined;
  },
  { limit, after }: After,
) {
  type Row = { id: string; system_id: string; name: string; semantic_version: string; created_at: Date };
  const { rows } = await tx.query<Row>(
    `SELECT v.id, v.system_id, s.name, v.semantic_version, v.created_at
     FROM system_versions v JOIN systems s ON s.id = v.system_id
     WHERE s.kind = 'system' AND s.lifecycle = 'active' AND v.lifecycle = 'published'
       AND (s.owner_id = $1 OR s.access = 'public')
       AND ($2::uuid IS NULL OR s.id = $2)
       AND ($3::text IS NULL OR strpos(lower(s.name), lower($3)) > 0)
       AND ($4::text IS NULL OR s.name > $4
            OR (s.name = $4 AND (v.created_at, v.id) < ($5::timestamptz, $6::uuid)))
       AND ($8::boolean IS NOT TRUE OR NOT EXISTS (
            SELECT FROM system_versions n WHERE n.system_id = s.id AND n.lifecycle = 'published'
              AND (n.created_at, n.id) > (v.created_at, v.id)))
     ORDER BY s.name, v.created_at DESC, v.id DESC LIMIT $7`,
    [
      principal.userId,
      filter.systemId ?? null,
      filter.q?.trim() || null,
      after?.[0] ?? null,
      after?.[1] ?? null,
      after?.[2] ?? null,
      limit + 1,
      filter.latest ?? false,
    ],
  );
  return pageOf(
    rows,
    limit,
    (row): CreationVersion => ({
      versionId: row.id,
      systemId: row.system_id,
      systemName: row.name,
      semanticVersion: row.semantic_version,
      createdAt: row.created_at.toISOString(),
    }),
    (row) => [row.name, row.created_at.toISOString(), row.id],
  );
}

type Described = Omit<CreationOptions, "extensions" | "systemId" | "systemName" | "semanticVersion">;

export async function readCreationOptions(
  services: CharacterServices,
  principal: Principal,
  versionId: string,
): Promise<CommandResult<CreationOptions>> {
  const found = await usableSystemVersion(services.pool, principal, versionId);
  if (found === undefined) return notFound;
  const systemVersionId = found.version.versionId;
  const [described, offered] = await Promise.all([
    services.runtime.describeVersion({ versionId: systemVersionId, includeFields: true }),
    offeredExtensions(services.pool, principal, found.system.systemId),
  ]);
  if (!described.ok) return rulesFailure(described.error);
  // An extension may not fit this version of its system; such a one is not offered.
  const fits = await Promise.all(
    offered.map(async ({ extension, version }) => {
      const ref = { extensionId: extension.systemId, versionId: version.versionId };
      return (await services.packages.loadEffective(systemVersionId, [ref])).ok;
    }),
  );
  return {
    ok: true,
    replayed: false,
    result: {
      ...(described.value as Described),
      systemId: found.system.systemId,
      systemName: found.system.name,
      semanticVersion: found.version.semanticVersion,
      extensions: offered
        .filter((_choice, index) => fits[index])
        .map(({ extension, version }) => ({
          extensionId: extension.systemId,
          name: extension.name,
          versionId: version.versionId,
          semanticVersion: version.semanticVersion,
        })),
    },
  };
}
