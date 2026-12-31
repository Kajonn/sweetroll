import { Trash2, X } from "lucide-react";
import { Button, IconButton } from "../../../design/Button.tsx";
import { TextField } from "../../../design/Field.tsx";
import { Group } from "../../../design/Frame.tsx";
import { texts } from "../../../i18n/texts.ts";
import { readSymbols, removeDie, writeSymbols } from "../../document/actions.ts";
import { changed } from "../../document/edit.ts";
import type { Die } from "../../document/types.ts";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { AmountField, NameField, SettledField } from "../inputs.tsx";
import { AddButton } from "./AddButton.tsx";

const t = texts("dieEditor", {
  sides: { one: "{count} side", other: "{count} sides" },
  hint: "Each side has a number, which counts when dice are added up. It can also show a word, or symbols that a roll counts, such as hit, hit, shield.",
  side: "Side {number}",
  value: "Number",
  label: "Shows",
  symbols: "Symbols",
  add: "Side",
  removeSide: "Remove side {number}",
  remove: "Delete the die",
});

type Face = Die["faces"][number];
const MOST = 20;

/** A die of the system's own, side by side. */
export function DieEditor({ die, onGone }: { die: Die; onGone: () => void }) {
  const { edit } = useBuilder();
  const set = (change: (die: Die) => Die, about?: string) =>
    edit((document) => ({ ...document, dice: changed(document.dice ?? [], die.id, change) }), about);
  const setFace = (index: number, change: (face: Face) => Face, about: string) =>
    set(
      (die) => ({ ...die, faces: die.faces.map((face, at) => (at === index ? change(face) : face)) }),
      `${die.id} ${index} ${about}`,
    );
  const { faces } = die;
  return (
    <div className={styles.editor}>
      <NameField
        value={die.label}
        onChange={(label) => set((die) => ({ ...die, label }), `${die.id} label`)}
      />
      <div className={styles.part}>
        <h3>{t("sides", { count: faces.length })}</h3>
        <p className={styles.quiet}>{t("hint")}</p>
        <ol className={styles.faces}>
          {faces.map((face, index) => {
            const number = index + 1;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: a side is known by its place.
              <li key={index}>
                <fieldset aria-label={t("side", { number })}>
                  <AmountField
                    label={t("value")}
                    value={face.value}
                    onChange={(value) => setFace(index, (face) => ({ ...face, value }), "value")}
                  />
                  <TextField
                    label={t("label")}
                    value={face.label ?? ""}
                    maxLength={120}
                    autoComplete="off"
                    onChange={(event) => {
                      const label = event.target.value;
                      setFace(
                        index,
                        ({ label: _, ...face }) => (label === "" ? face : { ...face, label }),
                        "label",
                      );
                    }}
                  />
                  <SettledField
                    label={t("symbols")}
                    value={writeSymbols(face.symbols)}
                    onChange={(text) => {
                      const symbols = readSymbols(text);
                      setFace(
                        index,
                        ({ symbols: _, ...face }) =>
                          Object.keys(symbols).length === 0 ? face : { ...face, symbols },
                        "symbols",
                      );
                    }}
                  />
                </fieldset>
                {faces.length > 1 && (
                  <IconButton
                    icon={X}
                    label={t("removeSide", { number })}
                    onClick={() =>
                      set((die) => ({ ...die, faces: die.faces.filter((_, at) => at !== index) }))
                    }
                  />
                )}
              </li>
            );
          })}
        </ol>
        {faces.length < MOST && (
          <AddButton
            onClick={() => set((die) => ({ ...die, faces: [...die.faces, { value: die.faces.length + 1 }] }))}
          >
            {t("add")}
          </AddButton>
        )}
      </div>
      <Group>
        <Button
          icon={Trash2}
          onClick={() => {
            edit((document) => removeDie(document, die.id));
            onGone();
          }}
        >
          {t("remove")}
        </Button>
      </Group>
    </div>
  );
}
