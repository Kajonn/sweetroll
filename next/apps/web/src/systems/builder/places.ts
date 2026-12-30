import type { Diagnostic } from "@sweetroll/contracts";
import { texts } from "../../i18n/texts.ts";
import type { ActionPlace, Owner, SystemDocument } from "../document/types.ts";
import { formulaUses, type Use } from "../document/uses.ts";
import { sayProblem } from "./problems.ts";

// Where in the builder each part of a document is edited, and so where a
// finding of the server leads.

export const areaNames = texts("areas", {
  basics: "Basics",
  attributes: "Attributes",
  dice: "Dice",
  items: "Items",
  sheet: "Sheet",
  advanced: "Advanced",
});
export const AREAS = ["basics", "attributes", "dice", "items", "sheet", "advanced"] as const;
export type Area = (typeof AREAS)[number];

/** An address within the builder. */
export const at = {
  attribute: ({ kind, id }: Owner, fieldId: string): string =>
    kind === "entity" ? `attributes?at=${id}.${fieldId}` : `items/${id}?at=${fieldId}`,
  action: ({ templateId, actionId }: ActionPlace): string =>
    templateId === undefined ? `dice/${actionId}` : `items/${templateId}/${actionId}`,
  item: (templateId: string): string => `items/${templateId}`,
  check: (validationId: string): string => `advanced?at=${validationId}`,
};

export type Finding = {
  readonly message: string;
  /** The server lets the draft be published all the same. */
  readonly minor: boolean;
  /** The address of the editor that can correct it. */
  readonly to: string;
  /** What it is about, by its name. */
  readonly about: string;
  /** The formula that is wrong. */
  readonly expressionId?: string | undefined;
};

export function findingsOf(document: SystemDocument, diagnostics: readonly Partial<Diagnostic>[]): Finding[] {
  const uses = formulaUses(document);
  return diagnostics.map(({ path = "", message = "", severity, code }) => ({
    message: sayProblem(message, code),
    minor: severity === "warning",
    ...placeOf(document, path, uses),
  }));
}

type Place = Pick<Finding, "to" | "about" | "expressionId">;

function placeOf(document: SystemDocument, path: string, uses: ReadonlyMap<string, readonly Use[]>): Place {
  const [part = "", first, inside, second] = path.split("/").slice(1);
  const index = Number(first);
  const area = (name: Area, about?: string): Place => ({ to: name, about: about ?? areaNames(name) });
  const ofFields = (owner: Owner, label: string, fields: SystemDocument["entities"][number]["fields"]) => {
    const field = inside === "fields" ? fields[Number(second)] : undefined;
    return field && { to: at.attribute(owner, field.id), about: `${label}: ${field.label}` };
  };
  switch (part) {
    case "metadata":
      return area("basics");
    case "entities": {
      const entity = document.entities[index];
      if (entity === undefined) return area("attributes");
      const owner = { kind: "entity", id: entity.id } as const;
      return ofFields(owner, entity.label, entity.fields) ?? area("attributes", entity.label);
    }
    case "templates": {
      const template = document.templates[index];
      if (template === undefined) return area("items");
      const { id, label } = template;
      const action = inside === "grantedActions" ? template.grantedActions[Number(second)] : undefined;
      if (action)
        return { to: at.action({ templateId: id, actionId: action.id }), about: `${label}: ${action.label}` };
      return ofFields({ kind: "template", id }, label, template.fields) ?? { to: at.item(id), about: label };
    }
    case "slots":
      return area("items", document.slots[index]?.label);
    case "actions": {
      const action = document.actions[index];
      return action ? { to: at.action({ actionId: action.id }), about: action.label } : area("dice");
    }
    case "dice":
      return area("dice", document.dice?.[index]?.label);
    case "decks":
      return area("dice", document.decks?.[index]?.label);
    case "sheets":
      return area("sheet", document.sheets[index]?.label);
    case "validations": {
      const check = document.validations[index];
      return check ? { to: at.check(check.id), about: check.message } : area("advanced");
    }
    case "referenceData":
      return area("advanced", document.referenceData[index]?.label);
    case "expressions": {
      const expression = document.expressions[index];
      const [use] = uses.get(expression?.id ?? "") ?? [];
      return { ...(use ? placeOfUse(document, use) : area("advanced")), expressionId: expression?.id };
    }
    default:
      return area("basics");
  }
}

/** Where a formula is edited. */
export function placeOfUse(document: SystemDocument, use: Use): Place {
  if (use.kind === "check") {
    const check = document.validations.find(({ id }) => id === use.validationId);
    return { to: at.check(use.validationId), about: check?.message ?? "" };
  }
  if ("owner" in use) {
    const { owner, fieldId } = use;
    const list = owner.kind === "entity" ? document.entities : document.templates;
    const one = list.find(({ id }) => id === owner.id);
    const field = one?.fields.find(({ id }) => id === fieldId);
    return { to: at.attribute(owner, fieldId), about: `${one?.label ?? ""}: ${field?.label ?? ""}` };
  }
  const template = document.templates.find(({ id }) => id === use.templateId);
  const action = (template?.grantedActions ?? document.actions).find(({ id }) => id === use.actionId);
  return {
    to: at.action(use),
    about: [template?.label, action?.label].filter((name) => name !== undefined).join(": "),
  };
}
