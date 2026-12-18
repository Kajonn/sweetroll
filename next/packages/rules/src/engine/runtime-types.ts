import type { PhysicalDraws } from "../dice/physical/resolution.ts";
import type { DieResult, RollBreakdown } from "../language/result.ts";
import type { BindingValue } from "../language/evaluate.ts";
import type { RollDetail, RollOutcome } from "../language/outcomes.ts";
import type { ExtensionRef } from "../language/compose.ts";
import type { PushContext } from "./push-context.ts";
import type { VersionChangeDirection, VersionChangeReport } from "./version-change.ts";
import type {
  CharacterEntryV1,
  FieldV1,
  ObjectTemplateV1,
  SlotDefinitionV1,
  TemplateKind,
} from "../package/schema/index.ts";

// The rules runtime's request, result and projection types.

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

/** Design 6.4: the remaining order of one deck, as stored for a campaign or a standalone character. */
export type DeckState = { deckId: DefinitionId; shuffleId: string; remaining: DefinitionId[]; total: number };
/** The stored deck state read under the caller's lock; `state` is null before the deck is first used. */
export type DeckContext = { state: Pick<DeckState, "shuffleId" | "remaining"> | null };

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
       * Template-granted actions execute against the named character entry.
       * Absent means an entity action. Entry commands (add, remove, edit) do
       * not pass through here; only execution does.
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
 * Roll visibility vocabulary shared by storage, DTOs and policy.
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
 * Activity-only outcome of a nominal template-granted action (template
 * action flagged `nominal: true`). No evaluation, no state change, no roll:
 * the caller records activity and shows `output` as display text.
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
      /** Design 6.4: the deck a draw or shuffle action uses, and how many cards a draw takes. */
      deck?: { deckId: DefinitionId; label: string; count?: number };
      target?: { entityId: DefinitionId; otherEntityIds?: DefinitionId[]; optional?: true };
      respondsTo?: true;
      inputs: CharacterProjectionActionInput[];
      validations: RuntimeValidation[];
      /**
       * Set on synthetic granted-action elements projected after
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
    /** Ready-made characters of this entity (design 6.1). */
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
   * Design 6.7/6.8: dry run of moving a character from one composition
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
