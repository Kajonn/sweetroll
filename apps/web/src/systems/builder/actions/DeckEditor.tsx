import { Trash2, X } from "lucide-react";
import { Button, IconButton } from "../../../design/Button.tsx";
import { LongTextField, SelectField } from "../../../design/Field.tsx";
import { Group } from "../../../design/Frame.tsx";
import { texts } from "../../../i18n/texts.ts";
import { changed, without } from "../../document/edit.ts";
import { idFor, idsOf } from "../../document/ids.ts";
import { removeDeck } from "../../document/remove.ts";
import type { Dataset, Deck } from "../../document/types.ts";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { NameField } from "../inputs.tsx";
import { AddButton } from "./AddButton.tsx";

const t = texts("deckEditor", {
  table: "Cards come from",
  tableHint: "The rows of a table are the cards.",
  cards: { one: "{count} card", other: "{count} cards" },
  card: "Card {number}",
  says: "What it says",
  add: "Card",
  most: "A deck can have {most} cards at most.",
  removeCard: "Remove {name}",
  remove: "Delete the deck",
});

export const MOST_CARDS = 200;

/** A deck and the names of its cards. */
export function DeckEditor({ deck, onGone }: { deck: Deck; onGone: () => void }) {
  const { document, edit } = useBuilder();
  const { referenceData, decks = [] } = document;
  const set = (change: Partial<Deck>, about?: string) =>
    edit(
      (document) => ({
        ...document,
        decks: changed(document.decks ?? [], deck.id, (one) => ({ ...one, ...change })),
      }),
      about,
    );
  const setCards = (change: (cards: Dataset["records"]) => Dataset["records"], about?: string) =>
    edit(
      (document) => ({
        ...document,
        referenceData: changed(document.referenceData, deck.datasetId, (table) => ({
          ...table,
          records: change(table.records),
        })),
      }),
      about,
    );
  const table = referenceData.find(({ id }) => id === deck.datasetId);
  const cards = table?.records ?? [];
  // A table with columns of its own says what stands on the cards; the rest are made here.
  const { columns } = table ?? {};
  const hasText = columns === undefined || columns.text === "text";
  const isShared = decks.some(({ id, datasetId }) => id !== deck.id && datasetId === deck.datasetId);
  return (
    <div className={styles.editor}>
      <NameField value={deck.label} onChange={(label) => set({ label }, `${deck.id} label`)} />
      {(referenceData.length > 1 || isShared) && (
        <SelectField
          label={t("table")}
          hint={t("tableHint")}
          value={deck.datasetId}
          onChange={(event) => set({ datasetId: event.target.value })}
        >
          {referenceData.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </SelectField>
      )}
      <div className={styles.part}>
        <h3>{t("cards", { count: cards.length })}</h3>
        <ul className={styles.terms}>
          {cards.map(({ id, label, values }, index) => (
            <li key={id}>
              <div className={styles.dice}>
                <NameField
                  label={t("card", { number: index + 1 })}
                  value={label}
                  onChange={(label) =>
                    setCards(
                      (cards) => changed(cards, id, (card) => ({ ...card, label })),
                      `${deck.datasetId} ${id}`,
                    )
                  }
                />
                {hasText && (
                  <LongTextField
                    label={t("says")}
                    rows={2}
                    maxLength={2000}
                    value={typeof values.text === "string" ? values.text : ""}
                    onChange={(event) => {
                      const text = event.target.value;
                      setCards(
                        (cards) =>
                          changed(cards, id, ({ values: { text: _, ...others }, ...card }) => ({
                            ...card,
                            values: text === "" && columns === undefined ? others : { ...others, text },
                          })),
                        `${deck.datasetId} ${id} text`,
                      );
                    }}
                  />
                )}
              </div>
              {cards.length > 1 && (
                <IconButton
                  icon={X}
                  label={t("removeCard", { name: label })}
                  onClick={() => setCards((cards) => without(cards, id))}
                />
              )}
            </li>
          ))}
        </ul>
        {cards.length < MOST_CARDS ? (
          <AddButton
            onClick={() => {
              const label = t("card", { number: cards.length + 1 });
              setCards((cards) => [...cards, { id: idFor(label, idsOf(cards), "card"), label, values: {} }]);
            }}
          >
            {t("add")}
          </AddButton>
        ) : (
          <p className={styles.quiet}>{t("most", { most: MOST_CARDS })}</p>
        )}
      </div>
      <Group>
        <Button
          icon={Trash2}
          onClick={() => {
            edit((document) => removeDeck(document, deck.id));
            onGone();
          }}
        >
          {t("remove")}
        </Button>
      </Group>
    </div>
  );
}
