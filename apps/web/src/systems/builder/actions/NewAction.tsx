import { useState } from "react";
import { SelectField } from "../../../design/Field.tsx";
import { texts } from "../../../i18n/texts.ts";
import { addAction, firstRoll, resourcesFor } from "../../document/actions.ts";
import { withItemsOf } from "../../document/extension.ts";
import { addLikeRoll, addSameRoll, addText, rollsOfOthers } from "../../document/items.ts";
import type { Owner, SystemDocument } from "../../document/types.ts";
import { wordsFor, wordsOf } from "../../document/words.ts";
import { useBuilder } from "../BuilderContext.ts";
import { NewForm } from "../NewForm.tsx";

const t = texts("newAction", {
  what: "What it does",
  roll: "Rolls dice",
  same: "Rolls like another item",
  resourceBump: "Changes a resource",
  resourceBatch: "Changes several resources, like a rest",
  draw: "Draws cards",
  shuffle: "Shuffles a deck",
  text: "Shows a text",
  dice: "Dice",
  pool: "A pool of dice",
  attribute: "Add an attribute",
  poolAttribute: "As many dice as",
  none: "None",
  three: "Three",
  like: "Like",
  likeHint: "Both use the same formulas. A change to them reaches both.",
  copyHint: "It gets formulas like those of the other one. Each changes alone.",
  ofItem: "{item}: {name}",
  resource: "Resource",
  deck: "Deck",
  sheet: "On the sheet of",
  noSheet: "No sheet",
});

type Kind = "roll" | "same" | "resourceBump" | "resourceBatch" | "draw" | "shuffle" | "text";
const DICE = ["d20", "2d6", "3d6", "d100", "pool"] as const;

/** Puts the new action into a document. */
export type MakeAction = (document: SystemDocument) => { document: SystemDocument; actionId: string };

/** Asks what a new action is called and what it does. */
export function NewAction({
  templateId,
  onDone,
}: {
  /** The item that gets the action, unless it is one of the sheet. */
  templateId?: string;
  onDone: (make: MakeAction) => void;
}) {
  const { document, extension } = useBuilder();
  const { entities, decks = [] } = document;
  const base = extension?.base;
  const [kind, setKind] = useState<Kind>("roll");
  const [entityId, setEntityId] = useState(entities[0]?.id ?? "");
  const [dice, setDice] = useState<string>(DICE[0]);
  const [attribute, setAttribute] = useState("");
  const [chosen, setChosen] = useState("");
  const isItem = templateId !== undefined;
  const owner: Owner = isItem ? { kind: "template", id: templateId } : { kind: "entity", id: entityId };
  const resources = resourcesFor(document, isItem ? { templateId } : { entityId });
  // The roll of an item reads its attributes and those of whoever has it.
  const words = isItem
    ? wordsFor(document, { kind: "roll", templateId, actionId: "" })
    : wordsOf(document, owner);
  const numbers = words.filter(({ type }) => type === "number");
  const others = isItem
    ? rollsOfOthers(base ? withItemsOf(document, base) : document, templateId).map(
        ({ place, item, label: name }) => ({
          id: `${place.templateId} ${place.actionId}`,
          label: t("ofItem", { item, name }),
          place,
        }),
      )
    : [];
  const canDo: Record<Kind, boolean> = {
    roll: true,
    same: others.length > 0,
    resourceBump: resources.length > 0,
    resourceBatch: resources.length > 0 && !isItem,
    draw: decks.length > 0 && !isItem,
    shuffle: decks.length > 0 && !isItem,
    text: isItem,
  };
  const kinds = (Object.keys(canDo) as Kind[]).filter((kind) => canDo[kind]);
  const isCards = kind === "draw" || kind === "shuffle";
  const from: readonly { id: string; label: string }[] = isCards
    ? decks
    : kind === "same"
      ? others
      : resources;
  const picked = from.find(({ id }) => id === chosen)?.id ?? from[0]?.id ?? "";

  const making = (name: string): MakeAction => {
    const place = { templateId, entityId: isItem || entityId === "" ? undefined : entityId };
    if (kind === "roll") {
      const source = firstRoll(dice, numbers.find((word) => word.source === attribute)?.source);
      return (document) => addAction(document, { name, kind, source }, place);
    }
    if (kind === "draw" || kind === "shuffle")
      return (document) => addAction(document, { name, kind, deckId: picked }, place);
    if (kind === "resourceBump" || kind === "resourceBatch")
      return (document) => addAction(document, { name, kind, resourceId: picked }, place);
    const other = others.find(({ id }) => id === picked);
    return (document) => {
      if (kind !== "same" || other === undefined) return addText(document, templateId ?? "", name);
      const same = { name, from: other.place };
      return base
        ? addLikeRoll(document, base, templateId ?? "", same)
        : addSameRoll(document, templateId ?? "", same);
    };
  };
  return (
    <NewForm onDone={(name) => onDone(making(name))}>
      {kinds.length > 1 && (
        <SelectField label={t("what")} value={kind} onChange={(event) => setKind(event.target.value as Kind)}>
          {kinds.map((kind) => (
            <option key={kind} value={kind}>
              {t(kind)}
            </option>
          ))}
        </SelectField>
      )}
      {!isItem && entities.length > 1 && (
        <SelectField
          label={t("sheet")}
          value={entityId}
          onChange={(event) => setEntityId(event.target.value)}
        >
          {entities.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
          <option value="">{t("noSheet")}</option>
        </SelectField>
      )}
      {kind === "roll" && (
        <SelectField label={t("dice")} value={dice} onChange={(event) => setDice(event.target.value)}>
          {DICE.map((dice) => (
            <option key={dice} value={dice}>
              {dice === "pool" ? t("pool") : /^d/.test(dice) ? `1${dice}` : dice}
            </option>
          ))}
        </SelectField>
      )}
      {kind === "roll" && numbers.length > 0 && (
        <SelectField
          label={t(dice === "pool" ? "poolAttribute" : "attribute")}
          value={attribute}
          onChange={(event) => setAttribute(event.target.value)}
        >
          <option value="">{t(dice === "pool" ? "three" : "none")}</option>
          {numbers.map(({ source, label }) => (
            <option key={source} value={source}>
              {label}
            </option>
          ))}
        </SelectField>
      )}
      {kind !== "roll" && kind !== "text" && (
        <SelectField
          label={t(isCards ? "deck" : kind === "same" ? "like" : "resource")}
          hint={kind === "same" ? t(base ? "copyHint" : "likeHint") : undefined}
          value={picked}
          onChange={(event) => setChosen(event.target.value)}
        >
          {from.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </SelectField>
      )}
    </NewForm>
  );
}
