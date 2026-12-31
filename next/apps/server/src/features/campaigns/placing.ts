import type { CharacterMutation, EntryTemplates } from "@sweetroll/contracts";
import { applicableBase } from "@sweetroll/rules";
import type { SystemPackageV1 } from "@sweetroll/rules/package";
import { reject } from "../../kernel/command.ts";
import type { Queryable } from "../../platform/database.ts";
import { reachOf } from "../../policy/campaigns.ts";
import { entryActivity } from "../characters/edits.ts";
import { actionOffers } from "../characters/library.ts";
import type { Step } from "../characters/play.ts";
import type { CharacterRecord } from "../characters/records.ts";
import { findTemplate, placeableTemplates, type TemplateRecord } from "./template-records.ts";

// Putting a campaign's template on a sheet. The sheet gets a copy. Only what
// all players see can be placed, also by a GM: a sheet is no place for secrets.

type Offer = EntryTemplates["templates"][number];
type CampaignSource = Extract<NonNullable<Offer["source"]>, { kind: "campaign" }>;

/** The templates of its campaign that a character can carry. */
export async function campaignOffers(
  tx: Queryable,
  rules: SystemPackageV1,
  { placement, entityDefinitionId }: CharacterRecord,
): Promise<Offer[]> {
  if (placement === null) return [];
  const templates = await placeableTemplates(tx, placement.campaignId);
  return templates.flatMap((template) => {
    const { templateId, campaignId, kind, content, revision, contentRevision } = template;
    const base = applicableBase(rules, entityDefinitionId, content);
    if (base === undefined) return [];
    return [
      {
        id: templateId,
        label: content.name,
        kind,
        fields: base?.fields ?? [],
        grantedActions: actionOffers(base?.grantedActions ?? []),
        source: { kind: "campaign", campaignId, templateId, templateRevision: revision, contentRevision },
        ...(kind === "item" && { defaultQuantity: content.defaultQuantity ?? 1 }),
      } as const,
    ];
  });
}

/** Puts a copy of a template on a sheet, at the revision that the person saw. */
export const placeTemplate = (
  source: CampaignSource,
  place: { readonly entryId: string; readonly slotId: string },
): Step<{ template: TemplateRecord; copy: ReturnType<Rules["copyTemplate"]> }, CharacterMutation> => ({
  kind: "character.place_template",
  input: { source, ...place },
  async load(tx, { placement }, { rules, userId }) {
    if (placement?.campaignId !== source.campaignId.toLowerCase()) return undefined;
    // As a player who is not named would see it.
    const reader = { reach: { ...reachOf("template", "player"), named: [] }, userId };
    const template = await findTemplate(tx, source, reader, "SHARE");
    if (template === undefined) return undefined;
    const { kind, content } = template;
    return { template, copy: rules.copyTemplate({ kind, content, source }, place) };
  },
  intent({ template, copy }) {
    const { status, revision, contentRevision, image } = template;
    if (
      status === "archived" ||
      revision !== source.templateRevision ||
      contentRevision !== source.contentRevision
    ) {
      return reject("conflict", "The template changed since you read it. Look at it again.");
    }
    if (copy === undefined) {
      return reject("unprocessable", "This character cannot use the template in this slot.");
    }
    return { kind: "addEntry", entry: { ...copy, ...(image !== null && { image }) } };
  },
  activity(_extra, resolved, rules) {
    const { details, ...activity } = entryActivity("entry_added", place.entryId, resolved, rules);
    return { ...activity, details: { ...details, templateId: source.templateId } };
  },
  result: ({ after }) => ({ characterId: after.characterId, revision: after.revision }),
});

type Rules = Parameters<Step<unknown, unknown>["load"]>[2]["rules"];
