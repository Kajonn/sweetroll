import { Trash2 } from "lucide-react";
import { Button } from "../../../design/Button.tsx";
import { CheckField, Choices } from "../../../design/Field.tsx";
import { Group } from "../../../design/Frame.tsx";
import { texts } from "../../../i18n/texts.ts";
import { withSlot } from "../../document/items.ts";
import { removeSlot } from "../../document/remove.ts";
import type { Slot } from "../../document/types.ts";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { AmountField, NameField } from "../inputs.tsx";
import { OnSheets } from "../OnSheets.tsx";
import { ITEM_KINDS, itemKindsName } from "./kinds.ts";

const t = texts("placeEditor", {
  accepts: "What goes in",
  limited: "Only so many fit",
  most: "How many",
  delete: "Delete",
});

const MOST = 200;

/** One place on a sheet that holds items. */
export function PlaceEditor({ place, onGone }: { place: Slot; onGone: () => void }) {
  const { edit } = useBuilder();
  const { id, label, accepts, maxEntries } = place;
  const set = (change: (place: Slot) => Slot, about?: string) =>
    edit((document) => withSlot(document, id, change), about && `${id} ${about}`);
  return (
    <div className={styles.editor}>
      <NameField value={label} onChange={(label) => set((place) => ({ ...place, label }), "label")} />
      <Choices label={t("accepts")}>
        {ITEM_KINDS.map((kind) => {
          const isIn = accepts.includes(kind);
          return (
            <CheckField
              key={kind}
              label={itemKindsName(kind)}
              checked={isIn}
              // A place that holds nothing is none.
              disabled={isIn && accepts.length === 1}
              onChange={() =>
                set((place) => ({
                  ...place,
                  accepts: ITEM_KINDS.filter((one) => (one === kind ? !isIn : accepts.includes(one))),
                }))
              }
            />
          );
        })}
      </Choices>
      <CheckField
        label={t("limited")}
        checked={maxEntries !== undefined}
        onChange={() =>
          set(({ maxEntries, ...rest }) => (maxEntries === undefined ? { ...rest, maxEntries: 10 } : rest))
        }
      />
      {maxEntries !== undefined && (
        <AmountField
          label={t("most")}
          whole
          min={1}
          max={MOST}
          value={maxEntries}
          onChange={(maxEntries) => set((place) => ({ ...place, maxEntries }), "most")}
        />
      )}
      <OnSheets thing={{ kind: "slot", slotId: id }} />
      <Group>
        <Button
          icon={Trash2}
          onClick={() => {
            edit((document) => removeSlot(document, id));
            onGone();
          }}
        >
          {t("delete")}
        </Button>
      </Group>
    </div>
  );
}
