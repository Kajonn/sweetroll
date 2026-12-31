import { EllipsisVertical, Pencil, Plus, Trash2, UserPlus } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "wouter";
import { Button } from "../../../design/Button.tsx";
import { SelectField } from "../../../design/Field.tsx";
import { Group } from "../../../design/Frame.tsx";
import { Dialog, Menu } from "../../../design/Overlay.tsx";
import { Empty, Section } from "../../../design/Surface.tsx";
import { texts } from "../../../i18n/texts.ts";
import { addEntity, addField } from "../../document/add.ts";
import { changed } from "../../document/edit.ts";
import { removeEntity } from "../../document/remove.ts";
import type { Entity, Owner } from "../../document/types.ts";
import { AttributeList } from "../AttributeList.tsx";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { NameField } from "../inputs.tsx";
import { NewAttribute } from "../NewAttribute.tsx";
import { NewForm } from "../NewForm.tsx";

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
  empty: "{name} has no attributes yet",
  list: "Attributes of {name}",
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
  const { edit } = useBuilder();
  const [search, setSearch] = useSearchParams();
  const [asked, setAsked] = useState<"attribute" | "edit" | "delete">();
  const { id, label, fields } = entity;
  const owner: Owner = { kind: "entity", id };
  const [entityId, openField] = search.get("at")?.split(".") ?? [];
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
        <AttributeList
          label={t("list", { name: label })}
          owner={owner}
          fields={fields}
          open={entityId === id ? openField : undefined}
          onOpen={show}
        />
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
  const [kind, setKind] = useState<Played>("playable");
  return (
    <NewForm onDone={(name) => onDone(name, kind)}>
      <WhoPlays value={kind} onChange={setKind} />
    </NewForm>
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
