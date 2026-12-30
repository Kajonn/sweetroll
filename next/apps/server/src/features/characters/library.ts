import type { ApplicableRolls, CharacterDecks, EntryTemplates } from "@sweetroll/contracts";
import { campaignRollRequirements, unqualifiedId } from "@sweetroll/rules";
import type { SystemPackageV1 } from "@sweetroll/rules/package";
import type { CommandResult } from "../../kernel/command.ts";
import type { Queryable } from "../../platform/database.ts";
import type { CharacterRecord } from "./records.ts";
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
      grantedActions: template.grantedActions.map((action) => ({
        id: action.id,
        label: action.label,
        actionKind: action.kind,
        ...campaignRollRequirements(action),
        inputs: action.kind === "roll" ? [...action.inputs] : [],
      })),
    };
  });

/** The decks of the rules with the cards left. Cards that a later version took out do not count. */
export async function readDecks(
  tx: Queryable,
  rules: SystemPackageV1,
  characterId: string,
): Promise<CharacterDecks["decks"]> {
  const decks = rules.decks ?? [];
  if (decks.length === 0) return [];
  const { rows } = await tx.query<{ deck_id: string; remaining: string[] }>(
    "SELECT deck_id, remaining FROM deck_states WHERE character_id = $1",
    [characterId],
  );
  const stored = new Map(rows.map((row) => [row.deck_id, row.remaining]));
  return decks.map(({ id, label, datasetId }) => {
    const records = rules.referenceData.find((dataset) => dataset.id === datasetId)?.records ?? [];
    const cards = new Set(records.map((card) => card.id));
    const remaining = stored.get(id)?.filter((card) => cards.has(card)).length ?? cards.size;
    return { deckId: id, label, total: cards.size, remaining };
  });
}

/** The latest rolls whose total can be put on a resource. */
export async function applicableRolls(tx: Queryable, characterId: string): Promise<ApplicableRolls["rolls"]> {
  const { rows } = await tx.query<{ id: string; output: string; total: number }>(
    `SELECT id, result->>'output' AS output, total FROM rolls
     WHERE character_id = $1 AND total > 0 ORDER BY created_at DESC, id DESC LIMIT 20`,
    [characterId],
  );
  return rows.map(({ id, output, total }) => ({ rollId: id, output, total }));
}
