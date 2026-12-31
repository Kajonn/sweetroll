import { assessDocument, documentDiagnosticPointers } from "@sweetroll/rules/authoring";
import { expect, it } from "vitest";
import { trailDocument } from "../../../tests/support/trail.ts";
import { removeSlot } from "../document/remove.ts";
import type { SystemDocument } from "../document/types.ts";
import { findingsOf } from "./places.ts";
import { sayProblem } from "./problems.ts";

const wrongIn = (change: (document: SystemDocument) => SystemDocument) => {
  const document = change(trailDocument);
  const { assessment } = assessDocument(document);
  return findingsOf(document, documentDiagnosticPointers(document, assessment.diagnostics));
};
const withSource = (id: string, source: string) => (document: SystemDocument) => ({
  ...document,
  expressions: document.expressions.map((one) => (one.id === id ? { ...one, source } : one)),
});

it("leads from a wrong formula to what uses it", () => {
  const guard = trailDocument.entities[0]?.fields.find(({ id }) => id === "guard");
  const expressionId = guard?.kind === "computed" ? guard.expressionId : "";
  expect(wrongIn(withSource(expressionId, "10 + fields.grce"))).toEqual([
    {
      to: "attributes?at=hero.guard",
      about: "Hero: Guard",
      message: "Nothing here is called grce.",
      minor: false,
      expressionId,
    },
  ]);
  const [strike] = wrongIn(withSource("strike_roll", "d20 +"));
  expect(strike).toMatchObject({ to: "items/spear/strike", about: "Ash spear: Strike" });
  expect(strike?.message).toBe("The formula stops too early.");
});

it("says that nobody can have an item when its formula reads what is not there", () => {
  const homeless = wrongIn((document) => removeSlot(document, "gear"));
  expect(homeless).toMatchObject([
    { to: "items/spear/strike", message: expect.stringContaining("no sheet has a place") },
  ]);
});

it("leads from a part of the document to where it is edited", () => {
  const about = (path: string) => {
    const [finding] = findingsOf(trailDocument, [{ path, message: "wrong" }]);
    return [finding?.to, finding?.about];
  };
  expect(about("/metadata/name")).toEqual(["basics", "Basics"]);
  expect(about("/entities/0/fields/0/max")).toEqual(["attributes?at=hero.might", "Hero: Might"]);
  expect(about("/entities/0/label")).toEqual(["attributes", "Hero"]);
  expect(about("/templates/0/fields/0/label")).toEqual(["items/spear?at=reach", "Ash spear: Reach"]);
  expect(about("/templates/0/grantedActions/0/label")).toEqual(["items/spear/strike", "Ash spear: Strike"]);
  expect(about("/templates/0")).toEqual(["items/spear", "Ash spear"]);
  expect(about("/actions/0/label")).toEqual([
    `dice/${trailDocument.actions[0]?.id}`,
    trailDocument.actions[0]?.label,
  ]);
  expect(about("/sheets/1/label")).toEqual(["sheet", "Story"]);
  expect(about("/sheets/1/sections/1/elements/0")).toEqual(["sheet?at=note_section", "Story: Notes"]);
  expect(about("/referenceData/0/records/1/values")).toEqual([
    "advanced/omens",
    expect.stringMatching(/^Omens: /),
  ]);
  expect(about("/decks/0")).toEqual(["dice", trailDocument.decks?.[0]?.label]);
  expect(about("/entities/9")).toEqual(["attributes", "Attributes"]);
  expect(about("")).toEqual(["basics", "Basics"]);
});

it("says a problem in words, and else as the rules do", () => {
  expect(sayProblem("inferred type text does not match declared number")).toBe(
    "The formula gives a text, and a number is needed.",
  );
  expect(sayProblem("Computed field dependency cycle detected.")).toBe(
    "These calculated attributes read each other in a circle.",
  );
  expect(sayProblem("lookup needs a scalar key")).toBe("Lookup needs a scalar key.");
});
