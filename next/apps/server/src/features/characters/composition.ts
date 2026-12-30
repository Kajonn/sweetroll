import type {
  CharacterCompositionCheck,
  CharacterMutation,
  Composition,
  CompositionChange,
  CompositionOptions,
} from "@sweetroll/contracts";
import type { VersionChangeReport } from "@sweetroll/rules";
import {
  type CommandMeta,
  type CommandResult,
  type Feature,
  failure,
  findReplay,
  type Rejection,
  runCommand,
  staleRevision,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import { characterRights } from "../../policy/characters.ts";
import { holdVersions, mayTakeStep, readCompositionOptions, stepTo } from "../systems/composition.ts";
import { notFound } from "../systems/services.ts";
import { type CharacterRecord, findCharacter, saveCharacter } from "./records.ts";
import { type CharacterServices, rulesFailure } from "./services.ts";
import { openCharacter } from "./sheet.ts";

// Moving a character to other rules: a later version, one extension more, less
// or newer, or back to the rules before the last change.

export async function readOptions(
  services: CharacterServices,
  principal: Principal,
  characterId: string,
): Promise<CompositionOptions | undefined> {
  const character = await openCharacter(services.pool, principal, characterId);
  return (
    character &&
    readCompositionOptions(services.pool, principal, character.composition, character.previousComposition)
  );
}

type Plan = {
  readonly target: Composition;
  readonly change: CompositionChange;
  readonly direction: "upgrade" | "revert";
  readonly report: VersionChangeReport;
};

/** What happens to the character when it moves, without moving it. */
async function planMove(
  services: CharacterServices,
  principal: Principal,
  character: CharacterRecord,
  wanted: Composition,
  unavailable: "not_found" | "conflict",
): Promise<{ ok: true; plan: Plan } | { ok: false; refusal: CommandResult<never> }> {
  const { composition: current, previousComposition } = character;
  const step = stepTo(wanted, current, previousComposition);
  if (!step.ok) return { ok: false, refusal: failure(step.refusal.code, step.refusal.message) };
  const { target, change } = step;
  if (!(await mayTakeStep(services.pool, principal, current, change))) {
    return { ok: false, refusal: failure(unavailable, UNAVAILABLE) };
  }
  const direction = change.kind === "revert" ? "revert" : "upgrade";
  const checked = await services.runtime.checkVersionChange({
    fromVersionId: current.systemVersionId,
    fromExtensions: current.extensions,
    toVersionId: target.systemVersionId,
    toExtensions: target.extensions,
    entityId: character.entityDefinitionId,
    state: character.state,
    direction,
  });
  if (!checked.ok) return { ok: false, refusal: rulesFailure(checked.error) };
  return { ok: true, plan: { target, change, direction, report: checked.value } };
}

const UNAVAILABLE = "These rules cannot be chosen, or not any longer.";

export async function checkMove(
  services: CharacterServices,
  principal: Principal,
  characterId: string,
  target: Composition,
): Promise<CommandResult<CharacterCompositionCheck>> {
  const character = await openCharacter(services.pool, principal, characterId);
  if (character === undefined) return notFound;
  const planned = await planMove(services, principal, character, target, "not_found");
  if (!planned.ok) return planned.refusal;
  const { direction, change, report } = planned.plan;
  const { nextState: _nextState, ...shown } = report;
  return {
    ok: true,
    replayed: false,
    result: { revision: character.revision, direction, change, report: shown },
  };
}

const ACTIVITY: Record<CompositionChange["kind"], string> = {
  revert: "system_version_reverted",
  system_upgrade: "system_version_upgraded",
  extension_add: "extension_added",
  extension_remove: "extension_removed",
  extension_upgrade: "extension_upgraded",
};

type Move = { readonly characterId: string; readonly target: Composition; readonly plan?: Plan };
type OpenMove = { readonly character: CharacterRecord; readonly allowed: boolean };

function blocked({ blockers }: VersionChangeReport): Rejection {
  const [first] = blockers;
  const reason = first === undefined ? "." : `: ${first.message}`;
  return {
    ok: false,
    code: "conflict",
    message: `This character cannot move to these rules${reason} Check the rules first to see everything that is in the way.`,
  };
}

const moveFeature: Feature<Move, OpenMove, CharacterRecord, CharacterMutation> = {
  kind: "character.composition",
  scope: "characters:write",
  receiptInput: ({ plan: _plan, ...request }) => request,
  async load(tx, { characterId, plan }, principal) {
    const character = await findCharacter(tx, characterId, { lock: true });
    if (character === undefined || plan === undefined) return undefined;
    // Someone may have closed or deleted the rules since the plan was made.
    await holdVersions(tx, plan.target);
    return { character, allowed: await mayTakeStep(tx, principal, character.composition, plan.change) };
  },
  canAccess: (principal, { character }) => characterRights(principal, character).change,
  revision: ({ character }) => character.revision,
  decide({ character, allowed }, { plan }, { now }) {
    if (plan === undefined) throw new Error("A move has to be planned first.");
    if (!allowed) return { ok: false, code: "conflict", message: UNAVAILABLE };
    const { target, change, direction, report } = plan;
    if (!report.ok || report.nextState === null) return blocked(report);
    const { characterId, composition: from } = character;
    const revision = character.revision + 1;
    const kind = ACTIVITY[change.kind];
    const payload = {
      fromVersionId: from.systemVersionId,
      toVersionId: target.systemVersionId,
      from,
      to: target,
      change,
      direction,
      updatedEntries: report.changedEntries.length,
      addedFields: report.addedFields,
      droppedFields: report.droppedFields,
    };
    return {
      ok: true,
      change: {
        ...character,
        composition: target,
        previousComposition: direction === "upgrade" ? from : null,
        state: report.nextState,
        revision,
        updatedAt: now.toISOString(),
      },
      result: { characterId, revision },
      activity: [{ kind, characterId, characterRevision: revision, audience: { kind: "owner" }, payload }],
      audit: [{ scopeType: "character", scopeId: characterId, kind, details: payload }],
      topics: [`character:${characterId}`],
    };
  },
  async save(tx, { character }, next) {
    await saveCharacter(tx, character, next);
  },
};

export async function moveCharacter(
  services: CharacterServices,
  principal: Principal,
  request: { readonly characterId: string; readonly target: Composition },
  meta: CommandMeta,
): Promise<CommandResult<CharacterMutation>> {
  const replayed = await findReplay<CharacterMutation>(services, moveFeature, principal, request, meta);
  if (replayed !== undefined) return replayed;
  const character = await openCharacter(services.pool, principal, request.characterId, "change");
  if (character === undefined) return notFound;
  // The plan holds for the state it was made from, so that has to be the one that is replaced.
  if (character.revision !== meta.expectedRevision) return staleRevision(character.revision);
  const planned = await planMove(services, principal, character, request.target, "conflict");
  if (!planned.ok) return planned.refusal;
  return runCommand(services.kernel, moveFeature, principal, { ...request, plan: planned.plan }, meta);
}
