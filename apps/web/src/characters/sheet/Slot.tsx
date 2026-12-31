import { useState } from "react";
import { List, Row } from "../../design/List.tsx";
import { Portrait } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { Part } from "../../shell/pages.ts";
import type { ActionElement, Entry, SlotElement } from "../../sync/subject.ts";
import { useTemplates } from "../templates.ts";
import { Actions } from "./Actions.tsx";
import { ENTRY } from "./dialogs.ts";
import { type Definition, definitionOf, detailOf } from "./entries.ts";
import { useEntryPicture, useSheet } from "./SheetContext.ts";
import styles from "./sheet.module.css";

const t = texts("slot", { empty: "Nothing here yet." });

/** The items of one kind that a character has, by name, each with what it can be used for. */
export function Slot({ slot, actions }: { slot: SlotElement; actions: readonly ActionElement[] }) {
  const { play } = useSheet();
  const [open, setOpen] = useState<string>();
  const needed = slot.entries.some(({ templateId, definition }) => templateId !== null && !definition);
  const { data: templates } = useTemplates(play.character, { enabled: needed });
  if (slot.entries.length === 0) return <p className={styles.nothing}>{t("empty")}</p>;
  // Their order on the server says nothing.
  const entries = slot.entries.toSorted((a, b) => a.label.localeCompare(b.label));
  const shown = entries.find(({ entryId }) => entryId === open);
  return (
    <>
      <List label={slot.label}>
        {entries.map((entry) => (
          <EntryRow
            key={entry.entryId}
            entry={entry}
            definition={definitionOf(entry, templates)}
            actions={actions.filter(({ entryId }) => entryId === entry.entryId)}
            onOpen={() => setOpen(entry.entryId)}
          />
        ))}
      </List>
      <Part
        page={ENTRY}
        entry={shown}
        definition={shown && definitionOf(shown, templates)}
        onClose={() => setOpen(undefined)}
      />
    </>
  );
}

function EntryRow({
  entry,
  definition,
  actions,
  onOpen,
}: {
  entry: Entry;
  definition: Definition | undefined;
  actions: readonly ActionElement[];
  onOpen: () => void;
}) {
  const { src } = useEntryPicture(entry.entryId);
  return (
    <Row
      title={entry.label}
      detail={detailOf(entry, definition)}
      before={src && <Portrait name={entry.label} src={src} size="s" />}
      open={(content, className) => (
        <button type="button" className={className} onClick={onOpen}>
          {content}
        </button>
      )}
    >
      {actions.length > 0 && <Actions actions={actions} />}
    </Row>
  );
}
