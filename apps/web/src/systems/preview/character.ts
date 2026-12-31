import type { CharacterPlay, EntryTemplates, PlayedSample } from "@sweetroll/contracts";
import { ApiError, type Call, type RouteKey } from "../../api/call.ts";
import { texts } from "../../i18n/texts.ts";
import type { GrantedAction, SystemDocument, Template } from "../document/types.ts";
import type { PlayerState, SamplePlayer } from "./player.ts";

const t = texts("sampleCharacter", {
  name: "Sample character",
  other: "Another character",
  campaign: "A campaign",
  answered: "A roll with a total of 10",
});

/** The IDs of what the sample can roll against. The server takes any for a character like it. */
const OTHER_CHARACTER = "00000000-0000-4000-8000-000000000001";
const OTHER_ROLL = "00000000-0000-4000-8000-000000000002";
const NOBODY = "00000000-0000-4000-8000-000000000000";
const EXAMPLE = "00000000-0000-4000-8000-000000000003";
const LONG_AGO = "2000-01-01T00:00:00.000Z";

export type Rules = {
  /** The draft that is tried. */
  readonly id: string;
  readonly document: SystemDocument;
  /** For an extension: the system that it adds to. */
  readonly base?: SystemDocument | undefined;
};

/** Dresses the answer of the server as a character, for the parts that draw every sheet. */
export function characterOf(
  { id, document, base }: Rules,
  played: PlayedSample,
  { rolls }: PlayerState,
): CharacterPlay {
  const { sample, view, decks, revision, entityId } = played;
  const entries = Object.entries(sample.state.entries ?? {}).map(([entryId, entry]) => ({
    entryId,
    slotId: entry.slotId,
    templateId: entry.templateId,
    values: entry.values,
    ...(entry.extensionId !== undefined && { extensionId: entry.extensionId }),
  }));
  const { name } = document.metadata;
  return {
    character: {
      characterId: EXAMPLE,
      name: t("name"),
      entityDefinitionId: entityId,
      lifecycle: "active",
      // Another draft has other items to choose from.
      systemVersionId: `${id} ${revision}`,
      revision,
      createdAt: LONG_AGO,
      updatedAt: LONG_AGO,
      ownerId: NOBODY,
      campaign: meetsOthers(document)
        ? { campaignId: NOBODY, controllers: [], placementGeneration: 0, returnOwnerId: null }
        : null,
      extensions: base ? [{ extensionId: id, versionId: EXAMPLE }] : [],
      values: {},
      entries,
      derivedValues: {},
      validations: [],
    } as CharacterPlay["character"],
    view,
    playable: true,
    rights: { manage: false, own: false },
    rules: {
      systemName: base?.metadata.name ?? name,
      semanticVersion: "0.0.0",
      extensions: base ? [{ name, semanticVersion: "0.0.0" }] : [],
    },
    campaignName: meetsOthers(document) ? t("campaign") : null,
    portrait: { revision: 0, portrait: null } as CharacterPlay["portrait"],
    entryImages: [],
    decks,
    applicableRolls: [...rolls],
  };
}

/** Whether anything in the rules is against someone. Such rolls are made in a campaign. */
function meetsOthers({ actions, templates }: SystemDocument): boolean {
  return [...actions, ...templates.flatMap(({ grantedActions }) => grantedActions)].some(
    (action) => action.kind === "roll" && (action.target !== undefined || action.respondsTo === true),
  );
}

/** What the sheet asks the server for a character, answered for the sample. */
export function sampleCall({ id, document, base }: Rules, player: SamplePlayer): Call {
  const answers: { readonly [Route in RouteKey]?: () => unknown } = {
    "GET /characters/{characterId}/templates": (): EntryTemplates => ({
      templates: [
        ...(base?.templates ?? []).map((template) => offerOf(template)),
        ...document.templates.map((template) => offerOf(template, base === undefined ? undefined : id)),
      ],
    }),
    "GET /characters/{characterId}/actions/{actionId}/roll-options": () => ({
      targets: [{ characterId: OTHER_CHARACTER, name: t("other") }],
      rolls: [{ rollId: OTHER_ROLL, output: t("answered") }],
    }),
    "GET /characters/{characterId}/rolls/{rollId}/push-options": () => {
      const push = player.get().played?.push;
      return push && { ...push.options, revision: 1 };
    },
  };
  return (async (route: RouteKey) => {
    const answer = answers[route]?.();
    if (answer) return answer;
    throw new ApiError("not_found", "The sample character has none.", 404);
  }) as unknown as Call;
}

type Offer = EntryTemplates["templates"][number];

const offerOf = ({ id, label, kind, fields, grantedActions }: Template, extensionId?: string): Offer => ({
  id,
  label,
  kind,
  fields,
  grantedActions: grantedActions.map(actionOf),
  ...(extensionId !== undefined && { source: { kind: "system", templateId: id, extensionId } }),
});

const actionOf = (action: GrantedAction): Offer["grantedActions"][number] => ({
  id: action.id,
  label: action.label,
  actionKind: action.kind,
  ...(action.kind === "roll" && action.target && { target: action.target }),
  ...(action.kind === "roll" && action.respondsTo && { respondsTo: true }),
  inputs: action.kind === "roll" ? action.inputs : [],
});
