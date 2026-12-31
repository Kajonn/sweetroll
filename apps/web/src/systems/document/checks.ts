import { changed } from "./edit.ts";
import { documentIds, idFor } from "./ids.ts";
import type { SystemDocument, Validation } from "./types.ts";
import { entityOfCheck, withFormula } from "./uses.ts";

// Checks: what players are told when something about their character is not
// right.

/** An ID is like the first words of the message. */
const LONGEST_START = 40;

/** Adds a check of a kind of character that finds nothing wrong yet. */
export function addCheck(
  document: SystemDocument,
  { message, entityId }: { message: string; entityId: string },
): { document: SystemDocument; checkId: string } {
  const id = idFor(message.slice(0, LONGEST_START), documentIds(document), "check");
  const formula = { name: id, context: "validation", resultType: "boolean", source: "true" } as const;
  const next = withFormula(document, formula, (rest, expressionId) => ({
    ...rest,
    validations: [
      ...rest.validations,
      { id, expressionId, severity: "warning", message, targetId: entityId, targetEntityId: entityId },
    ],
  }));
  return { document: next, checkId: id };
}

export const withCheck = (
  document: SystemDocument,
  checkId: string,
  change: (check: Validation) => Validation,
): SystemDocument => ({ ...document, validations: changed(document.validations, checkId, change) });

/** Where a check says what it has to say, as `entity.target`. */
export const targetOf = (document: SystemDocument, { id, targetId }: Validation): string =>
  `${entityOfCheck(document, id) ?? ""}.${targetId}`;

export function withTarget(document: SystemDocument, checkId: string, target: string): SystemDocument {
  const [targetEntityId = "", targetId = ""] = target.split(".");
  return withCheck(document, checkId, (check) => ({ ...check, targetId, targetEntityId }));
}
