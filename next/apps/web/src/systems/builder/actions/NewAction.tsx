import { type FormEvent, useState } from "react";
import { Button } from "../../../design/Button.tsx";
import { SelectField, TextField } from "../../../design/Field.tsx";
import { texts } from "../../../i18n/texts.ts";
import { firstRoll, type NewAction as Wanted, resourcesFor } from "../../document/actions.ts";
import type { Owner } from "../../document/types.ts";
import { wordsOf } from "../../document/words.ts";
import { useBuilder } from "../BuilderContext.ts";

const t = texts("newAction", {
  name: "Name",
  needed: "Give it a name.",
  what: "What it does",
  roll: "Rolls dice",
  resourceBump: "Changes a resource",
  resourceBatch: "Changes several resources, like a rest",
  draw: "Draws cards",
  shuffle: "Shuffles a deck",
  dice: "Dice",
  pool: "A pool of dice",
  attribute: "Add an attribute",
  poolAttribute: "As many dice as",
  none: "None",
  three: "Three",
  resource: "Resource",
  deck: "Deck",
  sheet: "On the sheet of",
  noSheet: "No sheet",
  add: "Add",
});

type Kind = Wanted["kind"];
const DICE = ["d20", "2d6", "3d6", "d100", "pool"] as const;

/** Asks what a new action is called and what it does. */
export function NewAction({
  templateId,
  onDone,
}: {
  /** The item that gets the action, unless it is one of the sheet. */
  templateId?: string;
  onDone: (wanted: Wanted, entityId: string | undefined) => void;
}) {
  const { document } = useBuilder();
  const { entities, decks = [] } = document;
  const [name, setName] = useState("");
  const [empty, setEmpty] = useState(false);
  const [kind, setKind] = useState<Kind>("roll");
  const [entityId, setEntityId] = useState(entities[0]?.id ?? "");
  const [dice, setDice] = useState<string>(DICE[0]);
  const [attribute, setAttribute] = useState("");
  const [chosen, setChosen] = useState("");
  const isItem = templateId !== undefined;
  const owner: Owner = isItem ? { kind: "template", id: templateId } : { kind: "entity", id: entityId };
  const resources = resourcesFor(document, isItem ? { templateId } : { entityId });
  const numbers = wordsOf(document, owner).filter(({ type }) => type === "number");
  const kinds: Kind[] = [
    "roll",
    ...(resources.length > 0 ? (["resourceBump"] as const) : []),
    ...(resources.length > 0 && !isItem ? (["resourceBatch"] as const) : []),
    ...(decks.length > 0 && !isItem ? (["draw", "shuffle"] as const) : []),
  ];
  const from = kind === "draw" || kind === "shuffle" ? decks : resources;
  const picked = from.find(({ id }) => id === chosen)?.id ?? from[0]?.id ?? "";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const label = name.trim();
    if (label === "") return setEmpty(true);
    const source = numbers.find((word) => word.source === attribute)?.source;
    const wanted: Wanted =
      kind === "roll"
        ? { name: label, kind, source: firstRoll(dice, source) }
        : kind === "draw" || kind === "shuffle"
          ? { name: label, kind, deckId: picked }
          : { name: label, kind, resourceId: picked };
    onDone(wanted, isItem || entityId === "" ? undefined : entityId);
  };
  return (
    <form onSubmit={submit} noValidate>
      <TextField
        label={t("name")}
        value={name}
        maxLength={120}
        autoComplete="off"
        data-first
        error={empty ? t("needed") : undefined}
        onChange={(event) => {
          setName(event.target.value);
          setEmpty(false);
        }}
      />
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
      {kind === "roll" ? (
        <>
          <SelectField label={t("dice")} value={dice} onChange={(event) => setDice(event.target.value)}>
            {DICE.map((dice) => (
              <option key={dice} value={dice}>
                {dice === "pool" ? t("pool") : /^d/.test(dice) ? `1${dice}` : dice}
              </option>
            ))}
          </SelectField>
          {numbers.length > 0 && (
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
        </>
      ) : (
        <SelectField
          label={t(kind === "draw" || kind === "shuffle" ? "deck" : "resource")}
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
      <Button look="primary" submit wide>
        {t("add")}
      </Button>
    </form>
  );
}
