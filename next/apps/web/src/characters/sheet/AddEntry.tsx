import { ArrowLeft, Pencil, Plus } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Button, IconButton } from "../../design/Button.tsx";
import { TextField } from "../../design/Field.tsx";
import { List, Row } from "../../design/List.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { Empty, Placeholder } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { Problem } from "../../shell/Problem.tsx";
import type { SlotElement } from "../../sync/subject.ts";
import { useTemplates } from "../templates.ts";
import { EntryForm, type Filled } from "./EntryForm.tsx";
import { fieldsOfTemplate, type Template } from "./entries.ts";
import { useSheet } from "./SheetContext.ts";
import styles from "./sheet.module.css";

const t = texts("addEntry", {
  open: "Add to {slot}",
  title: "Add to {slot}",
  find: "Find",
  own: "Something of your own",
  ownDetail: "With a name and texts that you write",
  back: "Back to the list",
  add: "Add",
  loading: "Loading what can be added",
  campaign: "From the campaign",
  nothing: "Nothing has this name",
  nothingText: "You can add something of your own with it.",
});

/** From here on it is quicker to type a few letters than to look through the list. */
const MANY = 8;

export function AddEntry({ slot }: { slot: SlotElement }) {
  const { editable } = useSheet();
  const [open, setOpen] = useState(false);
  if (!editable) return null;
  return (
    <>
      <IconButton
        look="plain"
        icon={Plus}
        label={t("open", { slot: slot.label })}
        onClick={() => setOpen(true)}
      />
      <Picker slot={slot} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

type Choice = Template | "own";

export function Picker({ slot, open, onClose }: { slot: SlotElement; open: boolean; onClose: () => void }) {
  const { run } = useSheet();
  const form = useId();
  const [choice, setChoice] = useState<Choice>();
  const [text, setText] = useState("");
  const close = () => {
    setChoice(undefined);
    setText("");
    onClose();
  };
  const add = ({ values, quantity }: Filled) => {
    if (choice === undefined) return;
    const isOwn = choice === "own";
    run({
      kind: "addEntry",
      entryId: crypto.randomUUID(),
      slotId: slot.slotId,
      label: isOwn ? String(values.name) : choice.label,
      ...(isOwn
        ? { templateId: null, values, ...(quantity !== undefined && { quantity }) }
        : from(choice, values, quantity)),
    } as Parameters<typeof run>[0]);
    close();
  };
  return (
    <Dialog
      title={choice && choice !== "own" ? choice.label : t("title", { slot: slot.label })}
      open={open}
      onClose={close}
      actions={
        choice && (
          <>
            <Button icon={ArrowLeft} look="quiet" onClick={() => setChoice(undefined)}>
              {t("back")}
            </Button>
            <Button look="primary" submit form={form}>
              {t("add")}
            </Button>
          </>
        )
      }
    >
      {open && choice === undefined && (
        <Offers slot={slot} text={text} onText={setText} onChoose={setChoice} />
      )}
      {choice && <EntryForm id={form} given={givenBy(choice, text)} onFilled={add} />}
    </Dialog>
  );
}

function givenBy(choice: Choice, text: string) {
  if (choice === "own") return { fields: undefined, values: text === "" ? {} : { name: text }, quantity: 1 };
  // The campaign decided the values of its items.
  if (choice.source?.kind === "campaign") return { fields: [], values: {}, quantity: undefined };
  const fields = fieldsOfTemplate(choice);
  return {
    fields,
    values: Object.fromEntries(fields.map((field) => [field.id, field.default])),
    quantity: choice.kind === "item" ? (choice.defaultQuantity ?? 1) : undefined,
  };
}

function from({ id, source }: Template, values: Filled["values"], quantity: number | undefined) {
  if (source?.kind === "campaign") return { templateId: null, source };
  const extensionId = source?.kind === "system" ? source.extensionId : undefined;
  return {
    templateId: id,
    ...(Object.keys(values).length > 0 && { values }),
    ...(quantity !== undefined && { quantity }),
    ...(source && { source }),
    ...(extensionId !== undefined && { extensionId }),
  };
}

function Offers({
  slot,
  text,
  onText,
  onChoose,
}: {
  slot: SlotElement;
  text: string;
  onText: (text: string) => void;
  onChoose: (choice: Choice) => void;
}) {
  const { play } = useSheet();
  const { data, error, isLoading, refetch } = useTemplates(play.character, { latest: true });
  const offered = useMemo(
    () => (data ?? []).filter(({ kind }) => slot.accepts.includes(kind)),
    [data, slot.accepts],
  );
  const wanted = text.trim().toLocaleLowerCase();
  const found = offered.filter(({ label }) => label.toLocaleLowerCase().includes(wanted));
  const groups = groupsOf(found, play);
  const row = (template: Template) => (
    <Row
      key={`${template.source?.kind === "system" ? template.source.extensionId : ""}${template.id}`}
      title={template.label}
      open={(content, className) => (
        <button type="button" className={className} onClick={() => onChoose(template)}>
          {content}
        </button>
      )}
    />
  );
  return (
    <>
      {offered.length > MANY && (
        <TextField
          label={t("find")}
          type="search"
          value={text}
          data-first
          onChange={(event) => onText(event.target.value)}
        />
      )}
      {isLoading && <Placeholder label={t("loading")} />}
      {error && data === undefined && <Problem error={error} onRetry={() => void refetch()} />}
      {wanted !== "" && found.length === 0 && <Empty title={t("nothing")}>{t("nothingText")}</Empty>}
      {groups.map(({ name, templates }) => (
        <div key={name}>
          {groups.length > 1 && <h3 className={styles.origin}>{name}</h3>}
          <List label={name}>{templates.map(row)}</List>
        </div>
      ))}
      <List label={t("own")}>
        <Row
          title={t("own")}
          detail={t("ownDetail")}
          before={<Pencil size={20} aria-hidden />}
          open={(content, className) => (
            <button type="button" className={className} onClick={() => onChoose("own")}>
              {content}
            </button>
          )}
        />
      </List>
    </>
  );
}

/** The items by where they are from: the system, each extension, the campaign. */
function groupsOf(templates: readonly Template[], { character, rules }: ReturnType<typeof useSheet>["play"]) {
  const extensions = character.extensions.map(({ extensionId }, place) => ({
    from: extensionId as string | undefined,
    name: rules.extensions[place]?.name ?? "",
  }));
  const origins = [{ from: undefined, name: rules.systemName }, ...extensions];
  const ofRules = origins.map(({ from, name }) => ({
    name,
    templates: templates.filter(
      ({ source }) =>
        source?.kind !== "campaign" && (source?.kind === "system" ? source.extensionId : undefined) === from,
    ),
  }));
  const campaign = templates.filter(({ source }) => source?.kind === "campaign");
  return [...ofRules, { name: t("campaign"), templates: campaign }].filter(
    ({ templates }) => templates.length > 0,
  );
}
