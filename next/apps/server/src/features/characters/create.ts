import { randomUUID } from "node:crypto";
import type { CharacterMutation, Composition } from "@sweetroll/contracts";
import type { CharacterStateV1 } from "@sweetroll/rules/documents";
import {
  type CommandMeta,
  type CommandResult,
  type Feature,
  findReplay,
  runCommand,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { ActivityEntry, AuditEntry } from "../../kernel/records.ts";
import { holdVersions, usableComposition } from "../systems/composition.ts";
import { type CharacterRecord, insertCharacter, NO_ART } from "./records.ts";
import { type CharacterServices, rulesFailure } from "./services.ts";

export type CreateCharacter = {
  readonly systemVersionId: string;
  readonly extensions?: Composition["extensions"] | undefined;
  readonly entityDefinitionId: string;
  readonly name: string;
  readonly presetId?: string | undefined;
  readonly initialValues?: Readonly<Record<string, unknown>> | undefined;
};

type NewCharacter = {
  readonly request: CreateCharacter;
  readonly characterId: string;
  readonly composition: Composition;
  readonly state: CharacterStateV1;
};

/** What a new character leaves in its activity and the audit log. */
export function born(
  { characterId, revision }: CharacterRecord,
  kind: string,
  payload: Record<string, unknown>,
  details = payload,
): { activity: ActivityEntry[]; audit: AuditEntry[] } {
  return {
    activity: [{ kind, characterId, characterRevision: revision, audience: { kind: "owner" }, payload }],
    audit: [{ scopeType: "character", scopeId: characterId, kind, details }],
  };
}

const createFeature: Feature<NewCharacter, true, CharacterRecord, CharacterMutation> = {
  kind: "character.create",
  scope: "characters:write",
  receiptInput: ({ request }) => request,
  async load(tx, { composition }, principal) {
    // Someone may have closed or deleted the rules since they were read.
    await holdVersions(tx, composition);
    return (await usableComposition(tx, principal, composition)).ok ? true : undefined;
  },
  canAccess: () => true,
  decide(_versions, { request, characterId, composition, state }, { principal, now }) {
    const time = now.toISOString();
    const character: CharacterRecord = {
      characterId,
      ownerId: principal.userId,
      name: request.name.trim(),
      entityDefinitionId: request.entityDefinitionId,
      composition,
      previousComposition: null,
      state,
      art: NO_ART,
      revision: 1,
      lifecycle: "active",
      createdAt: time,
      updatedAt: time,
    };
    return {
      ok: true,
      change: character,
      result: { characterId, revision: character.revision },
      ...born(character, "character_created", { entityDefinitionId: character.entityDefinitionId }),
    };
  },
  save: (tx, _versions, character) => insertCharacter(tx, character),
};

export async function createCharacter(
  services: CharacterServices,
  principal: Principal,
  request: CreateCharacter,
  meta: CommandMeta,
): Promise<CommandResult<CharacterMutation>> {
  const replayed = await findReplay<CharacterMutation>(services, createFeature, principal, request, meta);
  if (replayed !== undefined) return replayed;

  const { systemVersionId, extensions = [], entityDefinitionId, initialValues, presetId } = request;
  const usable = await usableComposition(services.pool, principal, { systemVersionId, extensions });
  if (!usable.ok) return usable;
  const composition = usable.result;
  const resolved = await services.runtime.resolve({
    versionId: composition.systemVersionId,
    extensions: composition.extensions,
    entityId: entityDefinitionId,
    intent: {
      kind: "initialize",
      standalone: true,
      ...(initialValues && { values: initialValues }),
      ...(presetId !== undefined && { preset: presetId }),
    },
  });
  if (!resolved.ok) return rulesFailure(resolved.error);
  const command = { request, characterId: randomUUID(), composition, state: resolved.value.state };
  return runCommand(services.kernel, createFeature, principal, command, meta);
}
