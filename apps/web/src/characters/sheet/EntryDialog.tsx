import { ImagePlus, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "../../design/Button.tsx";
import { Stat, Stats } from "../../design/List.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { Portrait } from "../../design/Surface.tsx";
import { isEmpty, valueText } from "../../fields/values.ts";
import { texts } from "../../i18n/texts.ts";
import { page, Part } from "../../shell/pages.ts";
import { Loading } from "../../shell/Screen.tsx";
import type { Entry } from "../../sync/subject.ts";
import { EntryForm, type Filled } from "./EntryForm.tsx";
import { amountText, type Definition, isCounted, isPersonal } from "./entries.ts";
import { useEntryPicture, useSheet } from "./SheetContext.ts";
import styles from "./sheet.module.css";

const t = texts("entryDialog", {
  save: "Save",
  remove: "Remove",
  worked: "Worked out by the rules",
  values: "Values",
  picture: "Picture",
  pictureOf: "Picture of {name}",
  sure: "Remove {name}?",
  sureText: "It is taken off this character. This cannot be undone.",
  keep: "Keep it",
  quantity: "Quantity",
  unknown: "This part of the rules is not on this device yet. Its values can be changed with a connection.",
});

const PICTURE = page<{ entry: Entry; onDone: () => void }>(() => import("../manage/EntryPicture.tsx"));

/** Everything about one item, to read and to change. */
export function EntryDialog({
  entry,
  definition,
  onClose,
}: {
  entry: Entry | undefined;
  definition: Definition | undefined;
  onClose: () => void;
}) {
  const { editable, ready, run } = useSheet();
  const picture = useEntryPicture(entry?.entryId);
  /** What the dialog asks for in place of the values. */
  const [asked, setAsked] = useState<"removal" | "picture">();
  const removing = asked === "removal";
  const form = useId();
  const close = () => {
    setAsked(undefined);
    onClose();
  };
  const known = entry !== undefined && (definition !== undefined || isPersonal(entry));
  const counted = entry !== undefined && isCounted(entry, definition);
  const canSave = known && (counted || definition === undefined || definition.fields.length > 0);
  const save = ({ values, quantity }: Filled) => {
    if (entry === undefined) return;
    const { entryId } = entry;
    const more = {
      ...(Object.keys(values).length > 0 && { values }),
      ...(quantity !== undefined && quantity !== (entry.quantity ?? 1) && { quantity }),
    };
    if (Object.keys(more).length > 0)
      run({ kind: "updateEntry", entryId, ...more } as Parameters<typeof run>[0]);
    close();
  };

  const actions = removing ? (
    <>
      <Button onClick={() => setAsked(undefined)}>{t("keep")}</Button>
      <Button
        look="danger"
        onClick={() => {
          if (entry) run({ kind: "removeEntry", entryId: entry.entryId });
          close();
        }}
      >
        {t("remove")}
      </Button>
    </>
  ) : (
    <>
      <Button icon={Trash2} look="quiet" onClick={() => setAsked("removal")}>
        {t("remove")}
      </Button>
      <Button icon={ImagePlus} look="quiet" disabled={!ready} onClick={() => setAsked("picture")}>
        {t("picture")}
      </Button>
      {canSave && (
        <Button look="primary" submit form={form}>
          {t("save")}
        </Button>
      )}
    </>
  );
  const name = entry?.label ?? "";
  const title = removing ? t("sure", { name }) : asked === "picture" ? t("pictureOf", { name }) : name;
  return (
    <Dialog
      title={title}
      open={entry !== undefined}
      onClose={close}
      actions={editable && asked !== "picture" && actions}
    >
      {removing && <p>{t("sureText")}</p>}
      {entry && asked === "picture" && (
        <Part page={PICTURE} meanwhile={<Loading />} entry={entry} onDone={() => setAsked(undefined)} />
      )}
      {entry && asked === undefined && (
        <>
          {picture.src && <Portrait name={entry.label} {...picture} size="l" />}
          <Facts entry={entry} definition={definition} withValues={!editable} />
          {editable && !known && <p className={styles.nothing}>{t("unknown")}</p>}
          {editable && canSave && (
            <EntryForm
              id={form}
              given={{
                fields: definition?.fields,
                values: entry.values,
                quantity: counted ? (entry.quantity ?? 1) : undefined,
              }}
              onFilled={save}
            />
          )}
        </>
      )}
    </Dialog>
  );
}

/** What nobody changes here: the texts of a campaign's item, and what the rules work out. */
function Facts({
  entry: { metadata, derived = [], values, quantity },
  definition,
  withValues,
}: {
  entry: Entry;
  definition: Definition | undefined;
  withValues: boolean;
}) {
  const own = withValues ? (definition?.fields ?? []).filter(({ id }) => !isEmpty(values[id])) : [];
  const ownTexts = withValues && definition === undefined ? [values.description, values.notes] : [];
  const paragraphs = [metadata?.description, metadata?.notes, ...ownTexts].filter((text) => !isEmpty(text));
  return (
    <>
      {paragraphs.map((text) => (
        <p key={String(text)} className={styles.text}>
          {String(text)}
        </p>
      ))}
      {derived.length > 0 && (
        <Stats label={t("worked")}>
          {derived.map(({ id, label, value }) => (
            <Stat key={id} label={label} value={valueText({}, value)} />
          ))}
        </Stats>
      )}
      {(own.length > 0 || (withValues && quantity !== undefined)) && (
        <Stats label={t("values")}>
          {own.map((field) => (
            <Stat
              key={field.id}
              label={field.label}
              value={
                field.kind === "resource"
                  ? amountText(values[field.id] as { current: number; max: number })
                  : valueText(field, values[field.id])
              }
            />
          ))}
          {quantity !== undefined && <Stat label={t("quantity")} value={valueText({}, quantity)} />}
        </Stats>
      )}
    </>
  );
}
