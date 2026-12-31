import { randomBytes, randomUUID } from "node:crypto";
import type { PlayedSample, Sample, SampleChange } from "@sweetroll/contracts";
import {
  type Composition,
  createEffectivePackageLoader,
  createSystemRuntime,
  type EffectivePackageLoader,
  findProjectedAction,
  PackageCache,
  type PreparedResolution,
  type RuntimeIntent,
  type RuntimeResolution,
} from "@sweetroll/rules";
import type { CharacterViewV1 } from "@sweetroll/rules/documents";
import type { SystemPackageV1 } from "@sweetroll/rules/package";
import { type CommandResult, failure } from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import { compileExtension } from "../extensions/extensions.ts";
import { notFound, type SystemServices } from "../systems/services.ts";
import { compileSystem, openDraft } from "../systems/workspace.ts";
import { rulesFailure } from "./services.ts";

// Playing a sample character on a draft, by the same rules engine that plays
// every character. Nothing is stored: the sample comes with the request and
// goes back with the answer. A draft has no version yet, so it goes by its own
// ID: a roll can be pushed as long as the draft stays the same.

/** Nobody has to prove how a sample's dice fell, so the secret lives as long as the process. */
const ROLL_SECRET = randomBytes(32).toString("hex");
/** The total of the roll that a sample answers, when its action answers one. */
const ANSWERED_TOTAL = 10;

export type SampleRequest = {
  readonly entityId?: string;
  readonly presetId?: string;
  readonly sample?: Sample;
  readonly change?: SampleChange;
};
type Rules = { readonly revision: number; readonly composition: Composition; load: EffectivePackageLoader };

export async function playSystemSample(
  services: SystemServices,
  principal: Principal,
  systemId: string,
  request: SampleRequest,
): Promise<CommandResult<PlayedSample>> {
  const open = await openDraft(services, principal, systemId, { kind: "system", right: "author" });
  if (open === undefined) return notFound;
  const compiled = compileSystem(open, systemId, "0.0.0");
  if (!compiled.ok) return compiled;
  return playSample(
    {
      revision: open.draft.revision,
      composition: { systemVersionId: systemId, extensions: [] },
      load: async () => ({ ok: true, value: compiled.package }),
    },
    request,
  );
}

export async function playExtensionSample(
  services: SystemServices,
  principal: Principal,
  extensionId: string,
  request: SampleRequest,
): Promise<CommandResult<PlayedSample>> {
  const open = await openDraft(services, principal, extensionId, { kind: "extension", right: "author" });
  if (open === undefined) return notFound;
  const compiled = await compileExtension(services, principal, open, extensionId, "0.0.0");
  if (!compiled.ok) return compiled;
  return playSample(
    {
      revision: open.draft.revision,
      composition: {
        systemVersionId: compiled.package.builtAgainstVersionId,
        extensions: [{ extensionId, versionId: extensionId }],
      },
      load: createEffectivePackageLoader({
        loadPackage: services.packages.loadSystem,
        loadExtensionPackage: async () => compiled.package,
        // A draft is not worth a place among the published packages.
        cache: new PackageCache(),
      }),
    },
    request,
  );
}

async function playSample(rules: Rules, request: SampleRequest): Promise<CommandResult<PlayedSample>> {
  const { systemVersionId: versionId, extensions } = rules.composition;
  const loaded = await rules.load(versionId, extensions);
  if (!loaded.ok) return rulesFailure(loaded.error);
  const { entities } = loaded.value;
  const entity =
    request.entityId === undefined
      ? (entities.find(({ kind }) => kind !== "npc") ?? entities[0])
      : entities.find(({ id }) => id === request.entityId);
  if (entity === undefined) return failure("unprocessable", "The draft has no such kind of character.");

  const runtime = createSystemRuntime({
    loadEffective: async () => loaded,
    authoritativeRollSecret: ROLL_SECRET,
  });
  const prepare = (entityId: string) => runtime.prepareResolve({ versionId, extensions, entityId });
  const prepared = await prepare(entity.id);
  if (!prepared.ok) return rulesFailure(prepared.error);
  const play = prepared.value;

  const { presetId, change } = request;
  const kept = request.sample && play({ state: request.sample.state, intent: { kind: "observe" } });
  const before = kept?.ok
    ? kept
    : play({ intent: { kind: "initialize", ...(presetId !== undefined && { preset: presetId }) } });
  if (!before.ok) return rulesFailure(before.error);
  const decks = kept?.ok ? (request.sample?.decks ?? {}) : {};

  const answer = (after: RuntimeResolution, executionId: string): CommandResult<PlayedSample> => {
    const left = after.deck
      ? {
          ...decks,
          [after.deck.deckId]: { shuffleId: after.deck.shuffleId, remaining: after.deck.remaining },
        }
      : decks;
    return {
      ok: true,
      replayed: false,
      result: {
        revision: rules.revision,
        entityId: entity.id,
        sample: { state: after.state, decks: left },
        fresh: !kept?.ok,
        view: after.projection,
        decks: cardsLeft(loaded.value, left),
        roll: after.roll && { rollId: executionId, ...after.roll },
        nominal: after.nominal,
        push: pushOf(play, after),
      },
    };
  };
  if (change === undefined) return answer(before.value, "");

  const executionId = randomUUID();
  const { state, projection } = before.value;
  const sampleOf = async (entityId: string) => {
    if (entityId === entity.id) return state;
    const other = await prepare(entityId);
    const started = other.ok ? other.value({ intent: { kind: "initialize" } }) : other;
    return started.ok ? started.value.state : undefined;
  };
  const intent = await intentOf(change, { executionId, play, projection, decks, sampleOf });
  const after = play({ state, intent });
  return after.ok ? answer(after.value, executionId) : rulesFailure(after.error);
}

type Ground = {
  readonly executionId: string;
  readonly play: PreparedResolution;
  readonly projection: CharacterViewV1;
  readonly decks: Sample["decks"];
  /** A character of this kind to roll against. */
  readonly sampleOf: (entityId: string) => Promise<RuntimeResolution["state"] | undefined>;
};

async function intentOf(change: SampleChange, ground: Ground): Promise<RuntimeIntent> {
  const { executionId } = ground;
  switch (change.kind) {
    case "setField":
      return { kind: "set", fieldId: change.fieldId, value: change.value };
    case "bumpResource":
      return { ...change, kind: "bump" };
    case "adjustResource":
      return { ...change, kind: "adjust" };
    case "setResource":
      return change;
    case "addEntry": {
      const { kind, values = {}, ...entry } = change;
      return { kind, entry: { ...entry, values } };
    }
    case "updateEntry":
    case "removeEntry":
      return change;
    case "push":
      return { ...change, executionId };
    case "act": {
      const { actionId, entryId, inputs = {} } = change;
      const deckId = entryId === undefined ? ground.play.deckIdFor(actionId) : null;
      const campaignRoll = await opponents(change, ground);
      return {
        kind: "action",
        actionId,
        inputs,
        executionId,
        ...(entryId !== undefined && { entryId }),
        ...(deckId !== null && { deck: { state: ground.decks[deckId] ?? null } }),
        ...(Object.keys(campaignRoll).length > 0 && { campaignRoll }),
      };
    }
  }
}

/** Nobody else plays, so the sample rolls against itself or a character like it, and answers a fixed total. */
async function opponents(
  { actionId, entryId, targetCharacterId, respondsTo }: Extract<SampleChange, { kind: "act" }>,
  { projection, sampleOf }: Ground,
) {
  const action = findProjectedAction(projection, actionId, entryId);
  const entityId = action?.target?.entityId;
  const state = targetCharacterId && entityId ? await sampleOf(entityId) : undefined;
  return {
    ...(targetCharacterId && entityId && state
      ? { target: { characterId: targetCharacterId, entityId, state } }
      : {}),
    ...(respondsTo === undefined ? {} : { opposed: { rollId: respondsTo, total: ANSWERED_TOTAL } }),
  };
}

function pushOf(play: PreparedResolution, after: RuntimeResolution): PlayedSample["push"] {
  const { roll, pushContext: context, state } = after;
  if (roll === null || context === undefined) return null;
  const options = play.pushOptions({ state, parent: roll, context });
  return options.ok ? { context, options: options.value } : null;
}

const cardsLeft = (rules: SystemPackageV1, decks: Sample["decks"]): PlayedSample["decks"] =>
  (rules.decks ?? []).map(({ id, label, datasetId }) => {
    const total = rules.referenceData.find((dataset) => dataset.id === datasetId)?.records.length ?? 0;
    return { deckId: id, label, total, remaining: decks[id]?.remaining.length ?? total };
  });
