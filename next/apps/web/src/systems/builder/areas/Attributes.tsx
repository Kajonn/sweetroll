import { EyeOff, Pencil, Plus, Trash2, TriangleAlert, UserPlus, EllipsisVertical } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { useSearchParams } from "wouter";
import { Button } from "../../../design/Button.tsx";
import { CheckField, SelectField, TextField } from "../../../design/Field.tsx";
import { Group } from "../../../design/Frame.tsx";
import { Row } from "../../../design/List.tsx";
import { Dialog, Menu } from "../../../design/Overlay.tsx";
import { SortableList } from "../../../design/Sortable.tsx";
import { Badge, Empty, Section } from "../../../design/Surface.tsx";
import { texts } from "../../../i18n/texts.ts";
import { addEntity, addField } from "../../document/add.ts";
import { changed, moved, withFields } from "../../document/edit.ts";
import { removeEntity } from "../../document/remove.ts";
import type { Entity, FieldKind, Owner } from "../../document/types.ts";
import { AttributeEditor } from "../AttributeEditor.tsx";
import { detailOf, isOnSheet, KINDS, kindName } from "../attributes.ts";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { NameField } from "../inputs.tsx";
import { at } from "../places.ts";

const t = texts("attributes", {
  none: "Who is this system about?",
  noneText: "Add a kind of character, such as Hero. Its attributes come next.",
  addKind: "Kind of character",
  another: "Another kind of character",
  newKind: "New kind of character",
  editKind: "About {name}",
  who: "Who plays it",
  players: "Players",
  gm: "Only the GM",
  ready: "Ready-made characters",
  readyHint: "Each row of the table is a character that someone can start with.",
  noReady: "None",
  add: "Add",
  done: "Done",
  edit: "Name and players",
  delete: "Delete",
  deleteSure: "Delete {name}?",
  deleteText: "Its attributes, sheets and checks are deleted with it. You can undo this.",
  keep: "Keep it",
  more: "More for {name}",
  attribute: "Attribute",
  attributeOf: "Attribute of {name}",
  newAttribute: "New attribute of {name}",
  name: "Name",
  needed: "Give it a name.",
  kind: "Kind",
  onSheet: "Show it on the sheet",
  empty: "{name} has no attributes yet",
  list: "Attributes of {name}",
  hidden: "Not on the sheet",
  problem: "Problem",
});

export default function Attributes() {
  const { document, edit } = useBuilder();
  const [adding, setAdding] = useState(false);
  const { entities } = document;
  const add = (
    <Button
      icon={UserPlus}
      look={entities.length === 0 ? "primary" : "plain"}
      onClick={() => setAdding(true)}
    >
      {t(entities.length === 0 ? "addKind" : "another")}
    </Button>
  );
  return (
    <>
      {entities.length === 0 && (
        <Empty title={t("none")} action={add}>
          {t("noneText")}
        </Empty>
      )}
      {entities.map((entity) => (
        <Kind key={entity.id} entity={entity} />
      ))}
      {entities.length > 0 && <Group>{add}</Group>}
      <Dialog title={t("newKind")} open={adding} onClose={() => setAdding(false)}>
        <NewKind
          onDone={(name, kind) => {
            edit((document) => addEntity(document, { name, kind }).document);
            setAdding(false);
          }}
        />
      </Dialog>
    </>
  );
}

/** One kind of character with its attributes. The one that is edited opens in its row. */
function Kind({ entity }: { entity: Entity }) {
  const { document, edit, findings } = useBuilder();
  const [search, setSearch] = useSearchParams();
  const [asked, setAsked] = useState<"attribute" | "edit" | "delete">();
  const { id, label, fields } = entity;
  const owner: Owner = { kind: "entity", id };
  const open = search.get("at");
  const show = (fieldId: string | undefined) =>
    setSearch(fieldId === undefined ? {} : { at: `${id}.${fieldId}` }, { replace: true });
  const close = () => setAsked(undefined);
  return (
    <Section
      title={label}
      label={t("list", { name: label })}
      aside={
        <div className={styles.pair}>
          <Button
            icon={Plus}
            aria-label={t("attributeOf", { name: label })}
            onClick={() => setAsked("attribute")}
          >
            {t("attribute")}
          </Button>
          <Menu
            label={t("more", { name: label })}
            icon={EllipsisVertical}
            items={[
              { label: t("edit"), icon: Pencil, onSelect: () => setAsked("edit") },
              { label: t("delete"), icon: Trash2, danger: true, onSelect: () => setAsked("delete") },
            ]}
          />
        </div>
      }
    >
      {fields.length === 0 ? (
        <Empty title={t("empty", { name: label })} />
      ) : (
        <SortableList
          label={t("list", { name: label })}
          items={fields}
          name={(field) => field.label}
          onMove={(from, to) =>
            edit((document) => withFields(document, owner, (fields) => moved(fields, from, to)))
          }
        >
          {(field, handle) => {
            const isOpen = open === `${id}.${field.id}`;
            const isWrong = findings.some(({ to }) => to === at.attribute(owner, field.id));
            return (
              <Row
                key={field.id}
                title={field.label}
                detail={detailOf(document, owner, field)}
                handle={handle}
                mark={
                  isWrong ? (
                    <Badge tone="danger" icon={TriangleAlert}>
                      {t("problem")}
                    </Badge>
                  ) : (
                    !isOnSheet(document, id, field.id) && (
                      <Badge tone="warn" icon={EyeOff}>
                        {t("hidden")}
                      </Badge>
                    )
                  )
                }
                open={(content, className) => (
                  <button
                    type="button"
                    className={className}
                    aria-expanded={isOpen}
                    onClick={() => show(isOpen ? undefined : field.id)}
                  >
                    {content}
                  </button>
                )}
              >
                {isOpen && <AttributeEditor owner={owner} field={field} onGone={() => show(undefined)} />}
              </Row>
            );
          }}
        </SortableList>
      )}
      <Dialog title={t("newAttribute", { name: label })} open={asked === "attribute"} onClose={close}>
        <NewAttribute
          onDone={(wanted) => {
            let made = "";
            edit((document) => {
              const { document: next, fieldId } = addField(document, owner, wanted);
              made = fieldId;
              return next;
            });
            close();
            show(made);
          }}
        />
      </Dialog>
      <Dialog
        title={t("editKind", { name: label })}
        open={asked === "edit"}
        onClose={close}
        actions={<Button onClick={close}>{t("done")}</Button>}
      >
        <EditKind entity={entity} />
      </Dialog>
      <Dialog
        title={t("deleteSure", { name: label })}
        open={asked === "delete"}
        onClose={close}
        actions={
          <>
            <Button onClick={close}>{t("keep")}</Button>
            <Button look="danger" onClick={() => edit((document) => removeEntity(document, id))}>
              {t("delete")}
            </Button>
          </>
        }
      >
        <p>{t("deleteText")}</p>
      </Dialog>
    </Section>
  );
}

type Played = "playable" | "npc";

function NewKind({ onDone }: { onDone: (name: string, kind: Played) => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Played>("playable");
  const [empty, setEmpty] = useState(false);
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() === "") return setEmpty(true);
        onDone(name.trim(), kind);
      }}
    >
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
      <WhoPlays value={kind} onChange={setKind} />
      <Button look="primary" submit wide>
        {t("add")}
      </Button>
    </form>
  );
}

const WhoPlays = ({ value, onChange }: { value: Played; onChange: (kind: Played) => void }) => (
  <SelectField label={t("who")} value={value} onChange={(event) => onChange(event.target.value as Played)}>
    <option value="playable">{t("players")}</option>
    <option value="npc">{t("gm")}</option>
  </SelectField>
);

function EditKind({ entity }: { entity: Entity }) {
  const { document, edit } = useBuilder();
  const set = (change: (entity: Entity) => Entity, about?: string) =>
    edit((document) => ({ ...document, entities: changed(document.entities, entity.id, change) }), about);
  return (
    <>
      <NameField
        value={entity.label}
        onChange={(label) => set((entity) => ({ ...entity, label }), `${entity.id} label`)}
      />
      <WhoPlays
        value={entity.kind ?? "playable"}
        onChange={(kind) => set((entity) => ({ ...entity, kind }))}
      />
      {document.referenceData.length > 0 && (
        <SelectField
          label={t("ready")}
          hint={t("readyHint")}
          value={entity.presetsFrom ?? ""}
          onChange={(event) => {
            const from = event.target.value;
            set(({ presetsFrom: _, ...rest }) => (from === "" ? rest : { ...rest, presetsFrom: from }));
          }}
        >
          <option value="">{t("noReady")}</option>
          {document.referenceData.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </SelectField>
      )}
    </>
  );
}

/** Asks what a new attribute is called and what it is. The rest has a value that fits most. */
export function NewAttribute({
  onDone,
  ofItem = false,
}: {
  onDone: (wanted: { name: string; kind: FieldKind; shown: boolean }) => void;
  ofItem?: boolean;
}) {
  const form = useId();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<FieldKind>("integer");
  const [shown, setShown] = useState(true);
  const [empty, setEmpty] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === "") return setEmpty(true);
    onDone({ name: name.trim(), kind, shown });
  };
  return (
    <form id={form} onSubmit={submit} noValidate>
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
      <SelectField
        label={t("kind")}
        value={kind}
        onChange={(event) => setKind(event.target.value as FieldKind)}
      >
        {KINDS.map((kind) => (
          <option key={kind} value={kind}>
            {kindName(kind)}
          </option>
        ))}
      </SelectField>
      {!ofItem && (
        <CheckField
          label={t("onSheet")}
          checked={shown}
          onChange={(event) => setShown(event.target.checked)}
        />
      )}
      <Button look="primary" submit wide>
        {t("add")}
      </Button>
    </form>
  );
}
