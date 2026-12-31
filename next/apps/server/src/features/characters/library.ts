import type { ApplicableRolls, CharacterDecks, EntryTemplates, RulesNames } from "@sweetroll/contracts";
import { campaignRollRequirements, unqualifiedId } from "@sweetroll/rules";
import type { SystemPackageV1 } from "@sweetroll/rules/package";
import type { ObjectTemplateV1 } from "@sweetroll/rules/schema";
import type { CommandResult } from "../../kernel/command.ts";
import type { Queryable } from "../../platform/database.ts";
import type { CharacterRecord, FoundCharacter } from "./records.ts";
import { deckOwner, rollsSeen } from "./roll-records.ts";
import { type CharacterServices, rulesFailure } from "./services.ts";

// What a character's rules offer: items for its slots, card decks and tables.

/** The rules of a character: its system version with its extensions put on it. */
export async function characterRules(
  services: CharacterServices,
  { composition }: CharacterRecord,
): Promise<CommandResult<SystemPackageV1>> {
  const loaded = await services.packages.loadEffective(composition.systemVersionId, composition.extensions);
  return loaded.ok ? { ok: true, replayed: false, result: loaded.value } : rulesFailure(loaded.error);
}

/** What the system, its extensions and the campaign of a character are called. */
export async function readNames(
  tx: Queryable,
  { composition, placement }: Pick<CharacterRecord, "composition" | "placement">,
): Promise<{ rules: RulesNames; campaignName: string | null }> {
  const { systemVersionId, extensions } = composition;
  const { rows } = await tx.query<{ id: string; name: string; version: string | null }>(
    `SELECT v.id, s.name, v.semantic_version AS version
     FROM system_versions v JOIN systems s ON s.id = v.system_id WHERE v.id = ANY($1::uuid[])
     UNION ALL SELECT id, title, NULL FROM campaigns WHERE id = $2`,
    [[systemVersionId, ...extensions.map(({ versionId }) => versionId)], placement?.campaignId ?? null],
  );
  const named = new Map(rows.map(({ id, name, version }) => [id, { name, semanticVersion: version ?? "" }]));
  const of = (id: string) => named.get(id) ?? { name: "", semanticVersion: "" };
  const { name: systemName, semanticVersion } = of(systemVersionId);
  return {
    rules: { systemName, semanticVersion, extensions: extensions.map(({ versionId }) => of(versionId)) },
    campaignName: placement && of(placement.campaignId).name,
  };
}

type Offer = EntryTemplates["templates"][number];

/** What an entry lets its character do, as far as a person has to know before choosing it. */
export const actionOffers = (actions: ObjectTemplateV1["grantedActions"]): Offer["grantedActions"] =>
  actions.map((action) => ({
    id: action.id,
    label: action.label,
    actionKind: action.kind,
    ...campaignRollRequirements(action),
    inputs: action.kind === "roll" ? [...action.inputs] : [],
  }));

/** The items of the rules. One from an extension is named by its plain ID and its extension. */
export const entryTemplates = (rules: SystemPackageV1): EntryTemplates["templates"] =>
  rules.templates.map((template) => {
    const { origin, id } = unqualifiedId(template.id);
    return {
      id,
      ...(origin !== null && { source: { kind: "system", templateId: id, extensionId: origin } as const }),
      label: template.label,
      kind: template.kind,
      fields: [...template.fields],
      grantedActions: actionOffers(template.grantedActions),
    };
  });

/** The decks of the rules with the cards left. Cards that a later version took out do not count. */
export async function readDecks(
  tx: Queryable,
  rules: SystemPackageV1,
  character: CharacterRecord,
): Promise<CharacterDecks["decks"]> {
  const decks = rules.decks ?? [];
  if (decks.length === 0) return [];
  const { column, id: owner } = deckOwner(character);
  const { rows } = await tx.query<{ deck_id: string; remaining: string[] }>(
    `SELECT deck_id, remaining FROM deck_states WHERE ${column} = $1`,
    [owner],
  );
  const stored = new Map(rows.map((row) => [row.deck_id, row.remaining]));
  return decks.map(({ id, label, datasetId }) => {
    const records = rules.referenceData.find((dataset) => dataset.id === datasetId)?.records ?? [];
    const cards = new Set(records.map((card) => card.id));
    const remaining = stored.get(id)?.filter((card) => cards.has(card)).length ?? cards.size;
    return { deckId: id, label, total: cards.size, remaining };
  });
}

/** The latest rolls whose total can be put on a resource. In a campaign they are everyone's. */
export async function applicableRolls(
  tx: Queryable,
  character: FoundCharacter,
  userId: string,
): Promise<ApplicableRolls["rolls"]> {
  const { sql, params } = rollsSeen(character, userId);
  const { rows } = await tx.query<{ id: string; output: string; total: number }>(
    `SELECT r.id, r.result->>'output' AS output, r.total FROM rolls r
     WHERE ${sql} AND r.total > 0 AND r.result->'breakdown'->'cards' IS NULL
     ORDER BY r.created_at DESC, r.id DESC LIMIT 20`,
    [...params],
  );
  return rows.map(({ id, output, total }) => ({ rollId: id, output, total }));
}
