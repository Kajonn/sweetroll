import { describe, expect, it } from "vitest";

import { actionDeckId, actionReferences, actionResourceIds } from "./action-references.ts";
import { batch, bump, draw, roll, shuffle } from "./test-actions.ts";

describe("action references", () => {
  it("name every expression, resource and deck with its path in the action", () => {
    expect(actionReferences(roll)).toEqual([
      { kind: "expression", id: "check_expr", path: "/expressionId" },
      { kind: "expression", id: "outcome_expr", path: "/outcomes/0/expressionId" },
      { kind: "expression", id: "detail_expr", path: "/details/0/expressionId" },
    ]);
    expect(actionReferences(batch).map((reference) => reference.path)).toEqual([
      "/steps/0/resourceId",
      "/steps/1/resourceId",
    ]);
    expect(actionReferences(bump)).toEqual([{ kind: "resource", id: "health", path: "/resourceId" }]);
    expect(actionReferences(draw)).toEqual([{ kind: "deck", id: "tarot", path: "/deckId" }]);
  });

  it("give the changed resources and the deck", () => {
    expect(actionResourceIds(bump)).toEqual(["health"]);
    expect(actionResourceIds(batch)).toEqual(["health", "health"]);
    expect(actionResourceIds(roll)).toEqual([]);
    expect(actionDeckId(shuffle)).toBe("lost");
    expect(actionDeckId(bump)).toBeNull();
  });
});
