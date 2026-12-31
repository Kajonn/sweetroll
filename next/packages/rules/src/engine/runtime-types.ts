import type { PhysicalDraws } from "../dice/physical/resolution.ts";
import type { CharacterStateV1, StoredValueV1 } from "../documents/character-state.ts";
import type {
  CharacterViewV1,
  ViewActionInputV1,
  ViewChoiceV1,
  ViewElementV1,
  ViewFieldConstraintsV1,
  ViewSectionV1,
  ViewSheetV1,
  ViewSlotEntryV1,
  ViewValidationV1,
} from "../documents/character-view.ts";
import type { RollAudienceV1, RollBindingV1, RollResultV1 } from "../documents/roll-result.ts";
import type { ResourceValueV1 } from "../fields/resource.ts";
import type { DieResult } from "../language/result.ts";
import type { ExtensionRef } from "../language/compose.ts";
import type { EntryEdit } from "./entry-edits.ts";
import type { PushContext } from "./push-context.ts";
import type { VersionChangeDirection, VersionChangeReport } from "./version-change.ts";
import type {
  CharacterEntryV1,
  FieldV1,
  ObjectTemplateV1,
  SlotDefinitionV1,
} from "../package/schema/index.ts";
import type { copyTemplate } from "../package/templates.ts";

// The rules runtime's request and result types. The stored state, the roll
// result and the sheet view are the versioned documents in `documents/`.

export type VersionId = string;
/** A version of a system with versions of its extensions. */
export type Composition = { systemVersionId: VersionId; extensions: readonly ExtensionRef[] };
export type DefinitionId = string;
export type CommandExecutionId = string;

export type RuntimeScalar = string | number | boolean | null;
export type RuntimeResourceValue = ResourceValueV1;
export type RuntimeStoredValue = StoredValueV1;
export type RuntimeStateV1 = CharacterStateV1;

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
  /** Entries go in and out of slots; the package says what each slot takes. */
  | EntryEdit
  | {
      kind: "action";
      physical?: PhysicalDraws | undefined;
      actionId: DefinitionId;
      inputs: Record<DefinitionId, unknown>;
      executionId: CommandExecutionId;
      /**
       * Template-granted actions execute against the named character entry.
       * Absent means an entity action.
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

export type RuntimeValidation = ViewValidationV1;
export type NormalizedDie = DieResult;
export type NormalizedRollBinding = RollBindingV1;
export type NormalizedRollAudience = RollAudienceV1;
export type NormalizedRoll = RollResultV1;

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

export type CharacterProjectionChoice = ViewChoiceV1;
export type CharacterProjectionFieldConstraints = ViewFieldConstraintsV1;
export type CharacterProjectionActionInput = ViewActionInputV1;
export type CharacterProjectionElement = ViewElementV1;
export type CharacterProjectionSlotEntry = ViewSlotEntryV1;
export type CharacterProjectionSection = ViewSectionV1;
export type CharacterProjectionSheet = ViewSheetV1;
export type CharacterProjectionV1 = CharacterViewV1;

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
  /** The request names an entry that the character does not have, or adds one that it has. */
  | "invalid_reference"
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

/** Whether a saved roll can be pushed, and the dice that a push rolls again. */
export type PushOptions = {
  canPush: boolean;
  /** Why not; null when the roll can be pushed. */
  reason: string | null;
  eligibleDiceIds: string[];
  nextAttempt: number;
  maxAttempts: number;
};

export type PreparedResolution = ((
  command: Pick<RuntimeRequest, "state" | "intent">,
) => RuntimeResult<RuntimeResolution>) & {
  /** The deck an entity action draws from or shuffles; null for every other action. */
  deckIdFor(actionId: DefinitionId): DefinitionId | null;
  pushOptions(roll: {
    state: RuntimeStateV1;
    parent: NormalizedRoll;
    context: PushContext;
  }): RuntimeResult<PushOptions>;
  /** What the sheet calls an entry. */
  entryName(entry: RuntimeStateV1["entries"][string]): string;
  /** The copy of a campaign's template for this character; undefined when it cannot use its base there. */
  copyTemplate(
    template: Parameters<typeof copyTemplate>[2],
    place: Parameters<typeof copyTemplate>[3],
  ): CharacterEntryV1 | undefined;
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
  /**
   * Loads and compares two sets of rules, so that any number of characters
   * can be tried on the second. It changes none of them.
   */
  prepareVersionChange(input: {
    from: Composition;
    to: Composition;
    direction: VersionChangeDirection;
  }): Promise<RuntimeResult<(character: { entityId: DefinitionId; state: unknown }) => VersionChangeReport>>;
}
