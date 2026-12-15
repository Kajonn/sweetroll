import { resolveRollContext, rollContextReferences } from "./roll-context.ts";
import { characterRuleBindings } from "./rule-bindings.ts";
import { derivedEntryError, slotsForEntity } from "./effective-entry.ts";
import { findOwnedAction } from "./action-ownership.ts";
import { makePushContext, resolveRuntimePush } from "./push.ts";
import type { PushContext } from "./push-context.ts";
export type { PushContext } from "./push-context.ts";
import type { DieResult, RollBreakdown } from "../language/result.ts";
import type { PublishedExtensionLoader, PublishedPackageLoader } from "./package-loader.ts";
import { createEffectivePackageLoader, type EffectivePackageLoader } from "./composition-loader.ts";
import type { ErrorReporter } from "./errors.ts";
import { unqualifiedId, type ExtensionRef } from "../language/compose.ts";
export type { ExtensionRef } from "../language/compose.ts";
import { buildCharacterProjection } from "./projection.ts";
import { decodeActionInputs, resolveGrantedAction } from "./resolve-entries.ts";
import { resolveObservedValues } from "./resolve.ts";
import { presetOptions, presetValues } from "./presets.ts";
import { describeRoll, mergeBindings, type RollDetail, type RollOutcome } from "../language/outcomes.ts";
import { resolveDeckAction } from "./decks.ts";
import { createDeterministicRng } from "./deterministic-rng.ts";
import { decodeRuntimeState, initializeState } from "./state.ts";
import { actionEvaluationFailure } from "./action-evaluation.ts";
import { evaluate, type BindingValue } from "../language/evaluate.ts";
import {
  checkVersionChange,
  type VersionChangeDirection,
  type VersionChangeReport,
} from "./version-change.ts";

export type { VersionChangeDirection, VersionChangeReport } from "./version-change.ts";
import type {
  CharacterEntryV1,
  EntityDefinitionV1,
  FieldV1,
  ObjectTemplateV1,
  SlotDefinitionV1,
  SystemPackageV1,
  TemplateKind,
} from "../package/schema/index.ts";

export { resolveGrantedAction } from "./resolve-entries.ts";
export type {
  GrantedActionOutcome,
  GrantedActionOwnership,
  GrantedActionRequest,
} from "./resolve-entries.ts";

export type VersionId = string;
export type DefinitionId = string;
export type CommandExecutionId = string;

export type RuntimeScalar = string | number | boolean | null;
export type RuntimeResourceValue = { current: number; max: number };
export type RuntimeStoredValue = RuntimeScalar | DefinitionId[] | RuntimeResourceValue;

export type RuntimeStateV1 = {
  schemaVersion: "1.0";
  values: Record<DefinitionId, RuntimeStoredValue>;
  entries: Record<string, CharacterEntryV1>;
};

export type CampaignRollContext = {
  target?: { characterId: string; entityId: DefinitionId; state: RuntimeStateV1 };
  opposed?: { rollId: string; total: number };
};

/** Design 6.4 (C13): the remaining order of one deck, as stored for a campaign or a standalone character. */
export type DeckState = { deckId: DefinitionId; shuffleId: string; remaining: DefinitionId[]; total: number };
/** The stored deck state read under the caller's lock; `state` is null before the deck is first used. */
export type DeckContext = { state: Pick<DeckState, "shuffleId" | "remaining"> | null };

import type { PhysicalDraws } from "../dice/physical/resolution.ts";

export type RuntimeIntent =
  | {
      kind: "push";
      physical?: PhysicalDraws | undefined;
      parent: NormalizedRoll;
      context: PushContext;
      executionId: string;
      optionsOnly?: boolean;
    }
  /** `standalone`: a character outside any campaign, which cannot use an `npc` entity (design 6.1). */
  | {
      kind: "initialize";
      values?: Record<DefinitionId, unknown>;
      standalone?: boolean;
      preset?: DefinitionId;
    }
  | { kind: "observe" }
  | { kind: "set"; fieldId: DefinitionId; value: unknown }
  | { kind: "bump"; resourceId: DefinitionId; direction: "up" | "down" }
  /** Design 6.3: apply an amount; the result is clamped to the resource's bounds. */
  | { kind: "adjust"; resourceId: DefinitionId; delta: unknown }
  /** Design 6.3: direct input of the current value and/or the character's maximum. */
  | { kind: "setResource"; resourceId: DefinitionId; current?: unknown; max?: unknown }
  | {
      kind: "action";
      physical?: PhysicalDraws | undefined;
      actionId: DefinitionId;
      inputs: Record<DefinitionId, unknown>;
      executionId: CommandExecutionId;
      /**
       * Task 5: template-granted actions execute against the named character
       * entry. Absent = entity action (unchanged path). Entry commands
       * (add/remove/edit) belong to Task 7; only execution wires through here.
       */
      entryId?: string;
      campaignRoll?: CampaignRollContext;
      /** Required for draw and shuffle actions. */
      deck?: DeckContext;
    };

export type RuntimeRequest = {
  versionId: VersionId;
  /** Design 6.8: extension versions the character is built on (none = base only). */
  extensions?: readonly ExtensionRef[];
  entityId: DefinitionId;
  state?: RuntimeStateV1;
  intent: RuntimeIntent;
};

export type RuntimeValidation = {
  validationId: DefinitionId;
  severity: "error" | "warning";
  message: string;
  targetDefinitionId: DefinitionId;
};

export type NormalizedDie = DieResult;

export type NormalizedRollBinding = {
  scope: "fields" | "inputs" | "item" | "aggregates" | "target" | "opposed";
  definitionId: DefinitionId;
  value: BindingValue;
};

/**
 * Roll visibility vocabulary shared by storage, DTOs and policy (I6 Task 8).
 * The Runtime itself is a rules evaluator, never a campaign policy engine:
 * it always stamps freshly evaluated rolls `owner_only`, and the Characters
 * module composes the authorized campaign audience after resolution.
 */
export type NormalizedRollAudience = "owner_only" | "gm_only" | "campaign";

export type NormalizedRoll = {
  targetCharacterId?: string;
  respondsTo?: string;
  push?: import("../language/result.ts").PushResult;
  breakdown: RollBreakdown;
  actionId: DefinitionId;
  expression: string;
  dice: NormalizedDie[];
  bindings: NormalizedRollBinding[];
  total: number;
  /** Design 6.4: the first outcome band whose condition holds, when the action defines bands. */
  outcome?: RollOutcome;
  /** Design 6.4: named numbers shown with the result, such as a margin. */
  details?: RollDetail[];
  output: string;
  audience: NormalizedRollAudience;
};

/**
 * Task 5: activity-only outcome of a nominal template-granted action
 * (template action flagged `nominal: true`). No evaluation, no state change,
 * no roll — the caller records activity and surfaces `output` as display
 * text. Consumed by Task 7 (entry commands + sheet UI).
 */
export type NominalActionResult = {
  actionId: DefinitionId;
  entryId: string;
  output: string;
};

export type CharacterProjectionChoice = {
  id: DefinitionId;
  label: string;
};

export type CharacterProjectionFieldConstraints = {
  required?: boolean;
  min?: number;
  max?: number;
  step?: number;
  minLength?: number;
  maxLength?: number;
  options?: CharacterProjectionChoice[];
};

export type CharacterProjectionActionInput = {
  id: DefinitionId;
  label: string;
  valueType: "integer" | "decimal" | "boolean" | "text";
  required: boolean;
  default: RuntimeScalar;
};

export type CharacterProjectionElement =
  | {
      kind: "heading";
      id: DefinitionId;
      text: string;
      level: 2 | 3;
    }
  | {
      kind: "field";
      id: DefinitionId;
      fieldId: DefinitionId;
      label: string;
      fieldKind:
        | "text"
        | "integer"
        | "decimal"
        | "boolean"
        | "singleChoice"
        | "multiChoice"
        | "computed"
        | "image";
      value: RuntimeScalar | DefinitionId[];
      editable: boolean;
      constraints: CharacterProjectionFieldConstraints;
      validations: RuntimeValidation[];
    }
  | {
      kind: "resource";
      id: DefinitionId;
      resourceId: DefinitionId;
      label: string;
      value: RuntimeResourceValue;
      min: number;
      max: number;
      step: number;
      resetTo: "min" | "max";
      computedMaximum?: boolean;
      validations: RuntimeValidation[];
    }
  | {
      kind: "action";
      id: DefinitionId;
      actionId: DefinitionId;
      label: string;
      actionKind: "roll" | "resourceBump" | "resourceBatch" | "draw" | "shuffle";
      /** Design 6.4 (C13): the deck a draw or shuffle action uses, and how many cards a draw takes. */
      deck?: { deckId: DefinitionId; label: string; count?: number };
      target?: { entityId: DefinitionId; otherEntityIds?: DefinitionId[]; optional?: true };
      respondsTo?: true;
      inputs: CharacterProjectionActionInput[];
      validations: RuntimeValidation[];
      /**
       * Task 5: set on synthetic granted-action elements projected after
       * their entry inside a slot. Absent = sheet-placed entity action.
       */
      entryId?: string;
    }
  | {
      kind: "slot";
      id: DefinitionId;
      slotId: DefinitionId;
      label: string;
      accepts: TemplateKind[];
      entries: CharacterProjectionSlotEntry[];
    };

export type CharacterProjectionSlotEntry = {
  source?: import("../package/schema/dynamic.ts").EntrySource;
  definition?: {
    id: string;
    label: string;
    kind: TemplateKind;
    fields: Array<
      CharacterProjectionFieldConstraints & {
        id: string;
        label: string;
        kind: Exclude<import("../package/schema/index.ts").FieldV1["kind"], "computed" | "image">;
        default: unknown;
      }
    >;
    grantedActions: Array<{
      id: string;
      label: string;
      kind: "roll" | "resourceBump";
      inputs: CharacterProjectionActionInput[];
      target?: { entityId: DefinitionId; otherEntityIds?: DefinitionId[]; optional?: true };
      respondsTo?: true;
    }>;
  };
  metadata?: { name: string; description?: string; notes?: string };
  entryId: string;
  templateId: DefinitionId | null;
  /** Design 6.8: extension of the entry's template; absent for base templates. */
  extensionId?: string;
  label: string;
  values: Record<string, unknown>;
  /** Computed template fields of the entry, in template order. Absent when the template has none. */
  derived?: Array<{ id: DefinitionId; label: string; value: RuntimeScalar }>;
  quantity?: number;
};

export type CharacterProjectionSection = {
  id: DefinitionId;
  label: string;
  elements: CharacterProjectionElement[];
};

export type CharacterProjectionSheet = {
  id: DefinitionId;
  label: string;
  sections: CharacterProjectionSection[];
};

export type CharacterProjectionV1 = {
  presentation?: import("../package/schema/index.ts").SystemPresentation;
  projectionVersion: "1.0";
  systemId: string;
  versionId: VersionId;
  packageChecksum: string;
  entityId: DefinitionId;
  entityLabel: string;
  sheets: CharacterProjectionSheet[];
  completionFields?: Extract<CharacterProjectionElement, { kind: "field" }>[];
  derivedValues: Record<DefinitionId, RuntimeScalar>;
  validations: RuntimeValidation[];
};

export type RuntimeResolution = {
  pushContext?: PushContext;
  versionId: VersionId;
  packageChecksum: string;
  state: RuntimeStateV1;
  derivedValues: Record<DefinitionId, RuntimeScalar>;
  validations: RuntimeValidation[];
  changedDefinitionIds: DefinitionId[];
  roll: NormalizedRoll | null;
  nominal: NominalActionResult | null;
  /** New deck state to store when the command drew from or shuffled a deck. */
  deck?: DeckState;
  projection: CharacterProjectionV1;
};

export type RuntimeErrorCode =
  | "bad_request"
  | "not_found"
  | "invalid_package"
  | "invalid_state"
  | "unsupported_field_value"
  | "push_unavailable"
  | "deck_empty"
  | "action_evaluation_failed"
  | "budget_exceeded"
  | "internal";

export type ActionEvaluationDiagnostic = {
  code: "arithmetic_failure";
  actionId: DefinitionId;
  expressionId: DefinitionId;
  message: string;
};

export type RuntimeError = {
  pushReason?: string;
  code: RuntimeErrorCode;
  message: string;
  definitionId?: DefinitionId;
  actionDiagnostics?: ActionEvaluationDiagnostic[];
};

export type RuntimeResult<T> = { ok: true; value: T } | { ok: false; error: RuntimeError };

export type VersionDescription = {
  versionId: VersionId;
  packageChecksum: string;
  entities: {
    id: DefinitionId;
    label: string;
    kind: "playable" | "npc";
    /** Ready-made characters of this entity (design 6.1, S3). */
    presets?: Array<{ id: DefinitionId; label: string }>;
    fields?: Exclude<FieldV1, { kind: "computed" | "image" }>[];
    slots?: SlotDefinitionV1[];
  }[];
  /** Base templates first; extension templates carry their plain `id` plus `extensionId`. */
  templates?: Array<
    Pick<ObjectTemplateV1, "id" | "label" | "kind" | "description" | "fields"> & { extensionId?: string }
  >;
};

export type PreparedResolution = ((
  command: Pick<RuntimeRequest, "state" | "intent">,
) => RuntimeResult<RuntimeResolution>) & {
  /** The deck an entity action draws from or shuffles; null for every other action. */
  deckIdFor(actionId: DefinitionId): DefinitionId | null;
};
type PrepareResolution = (
  scope: Pick<RuntimeRequest, "versionId" | "extensions" | "entityId">,
) => Promise<RuntimeResult<PreparedResolution>>;

export interface SystemRuntime {
  /** Load the immutable composition before a transaction takes row locks. */
  prepareResolve: PrepareResolution;
  resolve(input: RuntimeRequest): Promise<RuntimeResult<RuntimeResolution>>;
  describeVersion(input: {
    versionId: VersionId;
    extensions?: readonly ExtensionRef[];
    includeFields?: boolean;
  }): Promise<RuntimeResult<VersionDescription>>;
  /** Design 6.7 dry run: verify a stored state against another version of its system. */
  /**
   * Design 6.7/6.8 (E5): dry run of moving a character from one composition
   * (base version plus extensions) to another. Omitted extensions mean none.
   */
  checkVersionChange(input: {
    fromVersionId: VersionId;
    toVersionId: VersionId;
    fromExtensions?: readonly ExtensionRef[];
    toExtensions?: readonly ExtensionRef[];
    entityId: DefinitionId;
    state: unknown;
    direction: VersionChangeDirection;
  }): Promise<RuntimeResult<VersionChangeReport>>;
}

export function createSystemRuntime(input: {
  loadPackage: PublishedPackageLoader;
  /** Design 6.8: required to resolve characters built with extensions. */
  loadExtensionPackage?: PublishedExtensionLoader;
  authoritativeRollSecret: string;
  /** Design 11.4: reports unexpected package-load failures. */
  reportError?: ErrorReporter;
}): SystemRuntime {
  if (Buffer.byteLength(input.authoritativeRollSecret, "utf8") < 32) {
    throw new Error("Authoritative roll secret must be at least 32 UTF-8 bytes.");
  }
  const loadEffective = createEffectivePackageLoader({
    loadPackage: input.loadPackage,
    ...(input.loadExtensionPackage === undefined ? {} : { loadExtensionPackage: input.loadExtensionPackage }),
    ...(input.reportError === undefined ? {} : { reportError: input.reportError }),
  });

  const runtime: SystemRuntime = {
    async checkVersionChange(checkInput) {
      const from = await loadEffectivePackage(
        loadEffective,
        checkInput.fromVersionId,
        checkInput.fromExtensions,
      );
      if (!from.ok) return from;
      const to = await loadEffectivePackage(loadEffective, checkInput.toVersionId, checkInput.toExtensions);
      if (!to.ok) return to;
      return {
        ok: true,
        value: checkVersionChange({
          from: from.value,
          to: to.value,
          entityId: checkInput.entityId,
          state: checkInput.state,
          direction: checkInput.direction,
          sameComposition: sameComposition(
            { systemVersionId: checkInput.fromVersionId, extensions: checkInput.fromExtensions ?? [] },
            { systemVersionId: checkInput.toVersionId, extensions: checkInput.toExtensions ?? [] },
          ),
        }),
      };
    },

    async describeVersion(describeInput) {
      const loaded = await loadEffectivePackage(
        loadEffective,
        describeInput.versionId,
        describeInput.extensions,
      );
      if (!loaded.ok) return loaded;
      return {
        ok: true,
        value: {
          versionId: loaded.value.versionId,
          packageChecksum: loaded.value.integrity.checksum,
          entities: loaded.value.entities.map((entity) => ({
            id: entity.id,
            label: entity.label,
            kind: entity.kind ?? "playable",
            ...(entity.presetsFrom === undefined
              ? {}
              : { presets: presetOptions(entity, loaded.value.referenceData) ?? [] }),
            ...(describeInput.includeFields
              ? {
                  fields: entity.fields.filter(
                    (field) => field.kind !== "computed" && field.kind !== "image",
                  ),
                  slots: slotsForEntity(loaded.value, entity.id),
                }
              : {}),
          })),
          ...(describeInput.includeFields
            ? {
                templates: loaded.value.templates.map(({ id, label, kind, description, fields }) => {
                  const key = unqualifiedId(id);
                  return {
                    id: key.id,
                    label,
                    kind,
                    fields,
                    ...(key.origin === null ? {} : { extensionId: key.origin }),
                    ...(description === undefined ? {} : { description }),
                  };
                }),
              }
            : {}),
        },
      };
    },

    async prepareResolve(scope) {
      const loaded = await loadEffectivePackage(loadEffective, scope.versionId, scope.extensions);
      if (!loaded.ok) return loaded;
      const packageValue = loaded.value;
      const entity = packageValue.entities.find((candidate) => candidate.id === scope.entityId);
      if (entity === undefined) {
        return { ok: false, error: { code: "not_found", message: "Entity definition not found." } };
      }

      return {
        ok: true,
        value: Object.assign(
          (request: Pick<RuntimeRequest, "state" | "intent">) =>
            resolveCharacter(packageValue, entity, request),
          {
            deckIdFor(actionId: DefinitionId) {
              const action = findOwnedAction(packageValue, entity.id, actionId);
              return action?.kind === "draw" || action?.kind === "shuffle" ? action.deckId : null;
            },
          },
        ),
      };
    },
    async resolve(request) {
      const prepared = await runtime.prepareResolve(request);
      return prepared.ok ? prepared.value(request) : prepared;
    },
  };
  return runtime;

  function resolveCharacter(
    packageValue: SystemPackageV1,
    entity: EntityDefinitionV1,
    request: Pick<RuntimeRequest, "state" | "intent">,
  ): RuntimeResult<RuntimeResolution> {
    let stateResult: RuntimeResult<RuntimeStateV1>;
    let changedDefinitionIds: DefinitionId[] = [];
    let pendingRoll: {
      actionId: DefinitionId;
      expressionId: DefinitionId;
      inputs: Record<DefinitionId, RuntimeScalar>;
      executionId: CommandExecutionId;
      outputTemplate: string;
      action: Extract<SystemPackageV1["actions"][number], { kind: "roll" }>;
      campaignRoll?: CampaignRollContext;
    } | null = null;
    let roll: NormalizedRoll | null = null;
    let nominal: NominalActionResult | null = null;
    let deck: DeckState | undefined;
    let pushContext: PushContext | undefined;
    if (request.intent.kind === "initialize") {
      if (request.state !== undefined) {
        return {
          ok: false,
          error: { code: "bad_request", message: "Initialize does not accept existing state." },
        };
      }
      if (request.intent.standalone === true && entity.kind === "npc") {
        return {
          ok: false,
          error: {
            code: "bad_request",
            message: "A non-player entity is created by a GM inside a campaign.",
          },
        };
      }
      let values = request.intent.values;
      if (request.intent.preset !== undefined) {
        const preset = presetValues(entity, packageValue.referenceData, request.intent.preset);
        if (preset === null) return badRequest("This entity has no such preset.", request.intent.preset);
        values = { ...preset, ...values };
      }
      stateResult = initializeState(entity, values);
    } else if (request.intent.kind === "observe") {
      if (request.state === undefined) {
        return { ok: false, error: { code: "bad_request", message: "Observe requires state." } };
      }
      stateResult = decodeRuntimeState(entity, request.state);
    } else {
      if (request.state === undefined) {
        return { ok: false, error: { code: "bad_request", message: "Runtime command requires state." } };
      }
      stateResult = decodeRuntimeState(entity, request.state);
      if (!stateResult.ok) return stateResult;

      if (request.intent.kind === "push") {
        const pushed = resolveRuntimePush({
          pkg: packageValue,
          entity,
          state: stateResult.value,
          parent: request.intent.parent,
          context: request.intent.context,
          executionId: request.intent.executionId,
          secret: input.authoritativeRollSecret,
          physical: request.intent.physical,
          ...(request.intent.optionsOnly ? { optionsOnly: true } : {}),
        });
        if (!pushed.ok) return pushed;
        roll = pushed.value.roll;
        pushContext = pushed.value.context;
      } else if (request.intent.kind === "set") {
        const fieldId = request.intent.fieldId;
        const field = entity.fields.find((candidate) => candidate.id === fieldId);
        if (field === undefined || field.kind === "computed" || field.kind === "resource") {
          return badRequest("Field is not editable.", request.intent.fieldId);
        }
        if (field.kind === "image" && request.intent.value !== null) {
          return unsupportedImage(field.id);
        }
        const nextState = structuredClone(stateResult.value);
        nextState.values[field.id] = request.intent.value as RuntimeStoredValue;
        const decoded = decodeRuntimeState(entity, nextState);
        if (!decoded.ok) return badRequest("Field value is invalid.", field.id);
        changedDefinitionIds = sameValue(stateResult.value.values[field.id]!, decoded.value.values[field.id]!)
          ? []
          : [field.id];
        stateResult = decoded;
      } else if (request.intent.kind === "bump") {
        const bumped = changeResource(
          entity,
          stateResult.value,
          request.intent.resourceId,
          request.intent.direction === "up" ? 1 : -1,
        );
        if (!bumped.ok) return bumped;
        stateResult = { ok: true, value: bumped.value };
        changedDefinitionIds = [request.intent.resourceId];
      } else if (request.intent.kind === "adjust" || request.intent.kind === "setResource") {
        const edited =
          request.intent.kind === "adjust"
            ? adjustResource(entity, stateResult.value, request.intent.resourceId, request.intent.delta)
            : setResource(entity, stateResult.value, request.intent.resourceId, request.intent);
        if (!edited.ok) return edited;
        changedDefinitionIds = sameValue(
          stateResult.value.values[request.intent.resourceId]!,
          edited.value.values[request.intent.resourceId]!,
        )
          ? []
          : [request.intent.resourceId];
        stateResult = { ok: true, value: edited.value };
      } else if (request.intent.kind === "action" && request.intent.entryId !== undefined) {
        const granted = resolveGrantedAction({
          packageValue,
          entity,
          state: stateResult.value,
          entryId: request.intent.entryId,
          actionId: request.intent.actionId,
          inputs: request.intent.inputs,
          executionId: request.intent.executionId,
          authoritativeRollSecret: input.authoritativeRollSecret,
          physical: request.intent.physical,
          ...(request.intent.campaignRoll ? { campaignRoll: request.intent.campaignRoll } : {}),
        });
        if (!granted.ok) return granted;
        stateResult = { ok: true, value: granted.value.state };
        changedDefinitionIds = granted.value.changedDefinitionIds;
        roll = granted.value.roll;
        nominal = granted.value.nominal;
        pushContext = granted.value.pushContext;
      } else {
        const action = findOwnedAction(packageValue, entity.id, request.intent.actionId);
        if (action === undefined)
          return badRequest("Action does not belong to the entity.", request.intent.actionId);
        if (action.kind === "resourceBump") {
          if (request.intent.campaignRoll)
            return badRequest("A resource action cannot use a campaign roll context.", action.id);
          if (Object.keys(request.intent.inputs).length > 0) {
            const definitionId = Object.keys(request.intent.inputs)[0]!;
            return badRequest("Resource actions do not accept inputs.", definitionId);
          }
          const resource = entity.fields.find((field) => field.id === action.resourceId);
          if (resource?.kind !== "resource") return invalidPackage(action.resourceId);
          const current = stateResult.value.values[resource.id] as RuntimeResourceValue;
          const target =
            action.operation.kind === "reset"
              ? resource.resetTo === "max"
                ? current.max
                : resource.min
              : current.current + action.operation.amount;
          const changed = target !== current.current;
          const nextState = structuredClone(stateResult.value);
          nextState.values[resource.id] = { current: target, max: current.max };
          const decoded = decodeRuntimeState(entity, nextState);
          if (!decoded.ok) return badRequest("Resource action exceeds its bounds.", resource.id);
          stateResult = decoded;
          changedDefinitionIds = changed ? [resource.id] : [];
        } else if (action.kind === "resourceBatch") {
          if (request.intent.campaignRoll)
            return badRequest("A resource action cannot use a campaign roll context.", action.id);
          if (Object.keys(request.intent.inputs).length > 0) {
            return badRequest(
              "Resource actions do not accept inputs.",
              Object.keys(request.intent.inputs)[0]!,
            );
          }
          const nextState = structuredClone(stateResult.value);
          const changed = new Set<string>();
          for (const step of action.steps) {
            const resource = entity.fields.find((field) => field.id === step.resourceId);
            if (resource?.kind !== "resource") return invalidPackage(step.resourceId);
            const current = nextState.values[resource.id] as RuntimeResourceValue;
            const target =
              step.operation.kind === "reset"
                ? resource.resetTo === "max"
                  ? current.max
                  : resource.min
                : Math.max(resource.min, Math.min(current.max, current.current + step.operation.amount));
            if (target !== current.current) changed.add(resource.id);
            nextState.values[resource.id] = { current: target, max: current.max };
          }
          const decoded = decodeRuntimeState(entity, nextState);
          if (!decoded.ok) return badRequest("Resource action exceeds its bounds.", action.id);
          stateResult = decoded;
          changedDefinitionIds = [...changed].filter(
            (id) => !sameValue(request.state!.values[id]!, decoded.value.values[id]!),
          );
        } else if (action.kind === "draw" || action.kind === "shuffle") {
          if (request.intent.campaignRoll)
            return badRequest("A deck action cannot use a campaign roll context.", action.id);
          if (Object.keys(request.intent.inputs).length > 0) {
            return badRequest("Deck actions do not accept inputs.", Object.keys(request.intent.inputs)[0]!);
          }
          const resolved = resolveDeckAction({
            packageValue,
            action,
            context: request.intent.deck,
            executionId: request.intent.executionId,
            secret: input.authoritativeRollSecret,
          });
          if (!resolved.ok) return resolved;
          deck = resolved.value.deck;
          roll = resolved.value.roll;
        } else {
          const actionInputs = decodeActionInputs(action.inputs, request.intent.inputs);
          if (!actionInputs.ok) return actionInputs;
          pendingRoll = {
            action,
            actionId: action.id,
            expressionId: action.expressionId,
            inputs: actionInputs.value,
            executionId: request.intent.executionId,
            outputTemplate: action.outputTemplate,
            ...(request.intent.campaignRoll ? { campaignRoll: request.intent.campaignRoll } : {}),
          };
        }
      }
    }
    if (!stateResult.ok) return stateResult;

    for (const entry of Object.values(stateResult.value.entries)) {
      const siblings = Object.values(stateResult.value.entries).filter(
        (e) => e.slotId === entry.slotId && e.entryId !== entry.entryId,
      ).length;
      const error = derivedEntryError(packageValue, entity, entry, siblings);
      if (error) return { ok: false, error: { code: "invalid_state", message: error } };
    }
    const initialValues =
      request.intent.kind === "initialize"
        ? {
            ...(request.intent.preset === undefined
              ? {}
              : presetValues(entity, packageValue.referenceData, request.intent.preset)),
            ...request.intent.values,
          }
        : undefined;
    const observed = resolveObservedValues(
      packageValue,
      entity,
      stateResult.value,
      initialValues === undefined
        ? {}
        : {
            fill: new Set(
              entity.fields.flatMap((field) =>
                field.kind === "resource" &&
                field.startFull === true &&
                field.maxExpressionId !== undefined &&
                !Object.hasOwn(initialValues, field.id)
                  ? [field.id]
                  : [],
              ),
            ),
          },
    );
    if (!observed.ok) return observed;
    const observedState = observed.value.state;
    for (const field of entity.fields) {
      if (
        field.kind === "resource" &&
        field.maxExpressionId !== undefined &&
        !sameValue(stateResult.value.values[field.id]!, observedState.values[field.id]!) &&
        !changedDefinitionIds.includes(field.id)
      ) {
        changedDefinitionIds.push(field.id);
      }
    }
    stateResult = { ok: true, value: observedState };
    if (pendingRoll !== null) {
      const expression = packageValue.expressions.find(
        (candidate) => candidate.id === pendingRoll.expressionId,
      );
      if (expression === undefined || expression.context !== "roll")
        return invalidPackage(pendingRoll.expressionId);
      const bindings = characterRuleBindings(packageValue, entity, stateResult.value);
      Object.assign(bindings.fields, observed.value.derivedValues);
      bindings.inputs = pendingRoll.inputs;
      const context = resolveRollContext(packageValue, pendingRoll.action, pendingRoll.campaignRoll);
      if (!context.ok) return context;
      Object.assign(bindings, context.value);
      const physical = request.intent.kind === "action" ? request.intent.physical : undefined;
      physical?.checkExpression(expression.ast);
      const evaluated = evaluate(
        expression,
        bindings,
        createDeterministicRng(input.authoritativeRollSecret, pendingRoll.executionId),
        packageValue.effectiveLimits,
        physical?.draw,
      );
      if (!evaluated.ok) {
        return evaluated.diagnostics.some((diagnostic) => diagnostic.code === "budget_exceeded")
          ? budgetExceeded()
          : invalidPackage(expression.id);
      }
      const failure = actionEvaluationFailure(evaluated, pendingRoll.actionId, expression.id);
      if (failure !== null) return { ok: false, error: failure };
      if (evaluated.roll === null) return invalidPackage(expression.id);
      const {
        bindings: read,
        outputValues,
        ...described
      } = describeRoll({
        action: pendingRoll.action,
        expression: (id) => packageValue.expressions.find((candidate) => candidate.id === id),
        total: evaluated.roll.total,
        bindings,
        rolled: evaluated.rolled,
        limits: packageValue.effectiveLimits,
      });
      pushContext = makePushContext(packageValue, entity.id, pendingRoll.action, outputValues);
      roll = {
        ...rollContextReferences(pendingRoll.campaignRoll),
        actionId: pendingRoll.actionId,
        expression: evaluated.roll.expression,
        dice: evaluated.roll.dice,
        breakdown: evaluated.roll.breakdown,
        total: evaluated.roll.total,
        ...described,
        bindings: mergeBindings(evaluated.bindings, read),
        audience: "owner_only",
      };
    }
    const projection = buildCharacterProjection({
      packageValue,
      entity,
      state: stateResult.value,
      derivedValues: observed.value.derivedValues,
      validations: observed.value.validations,
    });
    return {
      ok: true,
      value: {
        versionId: packageValue.versionId,
        packageChecksum: packageValue.integrity.checksum,
        state: stateResult.value,
        derivedValues: observed.value.derivedValues,
        validations: observed.value.validations,
        changedDefinitionIds,
        roll,
        nominal,
        ...(deck === undefined ? {} : { deck }),
        ...(pushContext ? { pushContext } : {}),
        projection,
      },
    };
  }
}

/** Design 6.8 (E5): a base version plus extension versions, compared as a set. */
export type Composition = { systemVersionId: VersionId; extensions: readonly ExtensionRef[] };

export function canonicalComposition(composition: Composition): {
  systemVersionId: VersionId;
  extensions: ExtensionRef[];
} {
  return {
    systemVersionId: composition.systemVersionId,
    extensions: [...composition.extensions]
      .map(({ extensionId, versionId }) => ({ extensionId, versionId }))
      .sort((a, b) => a.extensionId.localeCompare(b.extensionId)),
  };
}

export function sameComposition(left: Composition, right: Composition): boolean {
  return JSON.stringify(canonicalComposition(left)) === JSON.stringify(canonicalComposition(right));
}

async function loadEffectivePackage(
  loadEffective: EffectivePackageLoader,
  versionId: VersionId,
  extensions: readonly ExtensionRef[] | undefined,
): Promise<RuntimeResult<SystemPackageV1>> {
  const loaded = await loadEffective(versionId, extensions);
  return loaded.ok
    ? loaded
    : { ok: false, error: { code: loaded.error.code, message: loaded.error.message } };
}

function changeResource(
  entity: EntityDefinitionV1,
  state: RuntimeStateV1,
  resourceId: string,
  direction: 1 | -1,
): RuntimeResult<RuntimeStateV1> {
  const resource = entity.fields.find((field) => field.id === resourceId);
  if (resource?.kind !== "resource") return badRequest("Resource does not belong to the entity.", resourceId);
  const current = state.values[resource.id] as RuntimeResourceValue;
  const nextState = structuredClone(state);
  nextState.values[resource.id] = {
    current: current.current + direction * resource.step,
    max: current.max,
  };
  const decoded = decodeRuntimeState(entity, nextState);
  return decoded.ok ? decoded : badRequest("Resource bump exceeds its bounds.", resource.id);
}

function resourceOf(entity: EntityDefinitionV1, state: RuntimeStateV1, resourceId: string) {
  const resource = entity.fields.find((field) => field.id === resourceId);
  if (resource?.kind !== "resource") return undefined;
  return { resource, value: state.values[resource.id] as RuntimeResourceValue };
}

function withResource(
  entity: EntityDefinitionV1,
  state: RuntimeStateV1,
  resourceId: string,
  value: RuntimeResourceValue,
): RuntimeResult<RuntimeStateV1> {
  const nextState = structuredClone(state);
  nextState.values[resourceId] = value;
  const decoded = decodeRuntimeState(entity, nextState);
  return decoded.ok ? decoded : badRequest("Resource value is outside its bounds or step.", resourceId);
}

/** Applies an amount such as damage or healing; the result stops at the minimum and the stored maximum. */
function adjustResource(
  entity: EntityDefinitionV1,
  state: RuntimeStateV1,
  resourceId: string,
  delta: unknown,
): RuntimeResult<RuntimeStateV1> {
  const owned = resourceOf(entity, state, resourceId);
  if (owned === undefined) return badRequest("Resource does not belong to the entity.", resourceId);
  if (typeof delta !== "number" || !Number.isFinite(delta) || delta === 0) {
    return badRequest("Resource amount must be a non-zero number.", resourceId);
  }
  const steps = delta / owned.resource.step;
  if (Math.abs(steps - Math.round(steps)) > 1e-9) {
    return badRequest("Resource amount must be a multiple of the resource's step.", resourceId);
  }
  const current = Math.max(owned.resource.min, Math.min(owned.value.max, owned.value.current + delta));
  return withResource(entity, state, resourceId, { current, max: owned.value.max });
}

/** Sets current and/or maximum. Lowering the maximum alone lowers a higher current value with it. */
function setResource(
  entity: EntityDefinitionV1,
  state: RuntimeStateV1,
  resourceId: string,
  input: { current?: unknown; max?: unknown },
): RuntimeResult<RuntimeStateV1> {
  const owned = resourceOf(entity, state, resourceId);
  if (owned === undefined) return badRequest("Resource does not belong to the entity.", resourceId);
  if (owned.resource.maxExpressionId !== undefined && input.max !== undefined) {
    return badRequest("This resource maximum is calculated by the rules.", resourceId);
  }
  if (input.current === undefined && input.max === undefined) {
    return badRequest("Provide a current value, a maximum, or both.", resourceId);
  }
  for (const value of [input.current, input.max]) {
    if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value))) {
      return badRequest("Resource values must be numbers.", resourceId);
    }
  }
  const max = (input.max as number | undefined) ?? owned.value.max;
  const current = (input.current as number | undefined) ?? Math.min(owned.value.current, max);
  return withResource(entity, state, resourceId, { current, max });
}

function sameValue(left: RuntimeStoredValue, right: RuntimeStoredValue): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function badRequest(message: string, definitionId?: string): RuntimeResult<never> {
  return {
    ok: false,
    error: { code: "bad_request", message, ...(definitionId === undefined ? {} : { definitionId }) },
  };
}

function unsupportedImage(definitionId: string): RuntimeResult<never> {
  return {
    ok: false,
    error: {
      code: "unsupported_field_value",
      message: "Image field values are not supported.",
      definitionId,
    },
  };
}

function budgetExceeded(): RuntimeResult<never> {
  return {
    ok: false,
    error: { code: "budget_exceeded", message: "Runtime evaluation budget exceeded." },
  };
}

function invalidPackage(definitionId: string): RuntimeResult<never> {
  return {
    ok: false,
    error: {
      code: "invalid_package",
      message: "Published package runtime references are invalid.",
      definitionId,
    },
  };
}
