import type { ActionInputV1, EntityDefinitionV1, SystemPackageV1 } from "../../package/schema/index.ts";
import type {
  CampaignRollContext,
  DeckContext,
  DeckState,
  NormalizedRoll,
  RuntimeResult,
  RuntimeStateV1,
} from "../runtime-types.ts";
import type { PendingRoll } from "./roll.ts";

/** A definition an action names, and where in the action it is named. */
export type ActionReference = { kind: "expression" | "deck" | "resource"; id: string; path: string };

/** What a character's action request supplies besides the action itself. */
export type ActionRun = {
  packageValue: SystemPackageV1;
  entity: EntityDefinitionV1;
  /** The character's state before the action. */
  state: RuntimeStateV1;
  inputs: Record<string, unknown>;
  campaignRoll: CampaignRollContext | undefined;
  deck: DeckContext | undefined;
  executionId: string;
  secret: string;
};

/** What running an action changes. A roll is evaluated after the character is observed. */
export type ActionEffect = {
  state?: RuntimeStateV1;
  changedDefinitionIds?: string[];
  roll?: NormalizedRoll | null;
  deck?: DeckState;
  pendingRoll?: PendingRoll;
};

/** The deck a sheet shows next to a draw or shuffle action. */
export type ActionDeckView = { deckId: string; label: string; count?: number };

/**
 * What the rules do with the entity actions of one kind. The action schema
 * stays in `package/schema/actions.ts`; `registry.ts` must list a behaviour
 * for every kind that schema allows.
 */
export type ActionBehaviour<A> = {
  /** Expressions, decks and resources the action names, for publication checks. */
  references(action: A): ActionReference[];
  /** Values the player supplies when running the action. */
  inputs(action: A): ActionInputV1[];
  /** The deck a sheet shows with the action, if any. */
  deckView(action: A, packageValue: SystemPackageV1): ActionDeckView | undefined;
  /** Runs the action for one character. */
  execute(action: A, run: ActionRun): RuntimeResult<ActionEffect>;
};

/** The first input the action does not accept, as the error for it. */
export function refuseInputs(inputs: Record<string, unknown>): string | undefined {
  return Object.keys(inputs)[0];
}
