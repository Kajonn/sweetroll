import type { DrawActionV1, ShuffleActionV1 } from "../../package/schema/index.ts";
import { resolveDeckAction } from "../decks.ts";
import { badRequest } from "../runtime-errors.ts";
import type { RuntimeResult } from "../runtime-types.ts";
import { refuseInputs, type ActionBehaviour, type ActionEffect, type ActionRun } from "./action-kind.ts";

/**
 * Design 6.4: draw and shuffle work on a deck's stored order, which the
 * caller reads under its lock and passes as `run.deck`.
 */
function deckAction<A extends DrawActionV1 | ShuffleActionV1>(): ActionBehaviour<A> {
  return {
    references: (action) => [{ kind: "deck", id: action.deckId, path: "/deckId" }],
    inputs: () => [],
    deckView: (action, packageValue) => ({
      deckId: action.deckId,
      label: packageValue.decks?.find((deck) => deck.id === action.deckId)?.label ?? action.deckId,
      ...(action.kind === "draw" ? { count: action.count } : {}),
    }),
    execute(action, run: ActionRun): RuntimeResult<ActionEffect> {
      if (run.campaignRoll) return badRequest("A deck action cannot use a campaign roll context.", action.id);
      const input = refuseInputs(run.inputs);
      if (input !== undefined) return badRequest("Deck actions do not accept inputs.", input);
      const resolved = resolveDeckAction({
        packageValue: run.packageValue,
        action,
        context: run.deck,
        executionId: run.executionId,
        secret: run.secret,
      });
      return resolved.ok ? { ok: true, value: resolved.value } : resolved;
    },
  };
}

export const drawAction = deckAction<DrawActionV1>();
export const shuffleAction = deckAction<ShuffleActionV1>();
