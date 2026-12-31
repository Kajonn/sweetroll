import { Trash2 } from "lucide-react";
import { useState } from "react";
import { useLocation, useSearchParams } from "wouter";
import { Button } from "../../../design/Button.tsx";
import { LongTextField, SelectField } from "../../../design/Field.tsx";
import { Group } from "../../../design/Frame.tsx";
import { Row } from "../../../design/List.tsx";
import { Dialog } from "../../../design/Overlay.tsx";
import { SortableList } from "../../../design/Sortable.tsx";
import { Notice } from "../../../design/Surface.tsx";
import { texts } from "../../../i18n/texts.ts";
import { linkTo } from "../../../shell/links.tsx";
import { addField } from "../../document/add.ts";
import { moved, withActions } from "../../document/edit.ts";
import { addSlot, hasPlace, type ItemKind, withTemplate } from "../../document/items.ts";
import { removeTemplate } from "../../document/remove.ts";
import { actionInWords } from "../../document/roll-words.ts";
import type { Owner, Template } from "../../document/types.ts";
import { type MakeAction, NewAction } from "../actions/NewAction.tsx";
import { PartOf } from "../actions/PartOf.tsx";
import { AttributeList } from "../AttributeList.tsx";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { NameField } from "../inputs.tsx";
import { Mark } from "../marks.tsx";
import { NewAttribute } from "../NewAttribute.tsx";
import { at } from "../places.ts";
import { ItemPicture } from "./ItemPicture.tsx";
import { ITEM_KINDS, itemKindName, itemKindsName } from "./kinds.ts";

const t = texts("itemEditor", {
  kind: "Kind",
  description: "Description",
  attributes: "Attributes",
  attributesHint: "What one of them has, such as a weight or how many charges are left.",
  attributesOf: "Attributes of {name}",
  attribute: "Attribute",
  newAttribute: "New attribute of {name}",
  actions: "Actions",
  actionsHint: "What someone can do with it. The buttons stand with it on the sheet.",
  actionsOf: "Actions of {name}",
  action: "Action",
  newAction: "New action of {name}",
  homeless: "No sheet has a place for it",
  homelessText: "Players can add it when a sheet has a place for this kind.",
  homelessExtension: "No sheet of the system has a place for this kind, so nobody can add it.",
  makePlace: "Add the place “{name}”",
  delete: "Delete",
});

const MOST = { fields: 64, actions: 16 } as const;

/** Everything about one item. Its actions have a page of their own, its attributes open here. */
export function ItemEditor({ item, onGone }: { item: Template; onGone: () => void }) {
  const { document, edit, findings, home, extension } = useBuilder();
  const [search, setSearch] = useSearchParams();
  const [, go] = useLocation();
  const [asked, setAsked] = useState<"attribute" | "action">();
  const { id, label, kind, description = "", fields, grantedActions } = item;
  const owner: Owner = { kind: "template", id };
  const close = () => setAsked(undefined);
  const show = (fieldId: string | undefined) =>
    setSearch(fieldId === undefined ? {} : { at: fieldId }, { replace: true });
  const set = (change: Partial<Template>, about?: string) =>
    edit((document) => withTemplate(document, id, (item) => ({ ...item, ...change })), about);
  const add = (making: MakeAction) => {
    let made = "";
    edit((document) => {
      const next = making(document);
      made = next.actionId;
      return next.document;
    });
    go(`${home}/${at.action({ templateId: id, actionId: made })}`);
  };
  return (
    <div className={styles.editor}>
      {findings
        .filter(({ to, minor }) => to === at.item(id) && !minor)
        .map(({ message }) => (
          <Notice key={message} tone="danger" title={message} />
        ))}
      {!hasPlace(document, kind) && (
        <Notice
          tone="warn"
          title={t("homeless")}
          action={
            !extension && (
              <Button
                onClick={() =>
                  edit(
                    (document) => addSlot(document, { name: itemKindsName(kind), accepts: [kind] }).document,
                  )
                }
              >
                {t("makePlace", { name: itemKindsName(kind) })}
              </Button>
            )
          }
        >
          {t(extension ? "homelessExtension" : "homelessText")}
        </Notice>
      )}
      <NameField value={label} onChange={(label) => set({ label }, `${id} label`)} />
      <SelectField
        label={t("kind")}
        value={kind}
        onChange={(event) => set({ kind: event.target.value as ItemKind })}
      >
        {ITEM_KINDS.map((kind) => (
          <option key={kind} value={kind}>
            {itemKindName(kind)}
          </option>
        ))}
      </SelectField>
      <LongTextField
        label={t("description")}
        rows={3}
        maxLength={2000}
        value={description}
        onChange={(event) => set({ description: event.target.value }, `${id} description`)}
      />
      <ItemPicture item={item} />
      <PartOf
        title={t("attributes")}
        {...(fields.length === 0 && { hint: t("attributesHint") })}
        add={t("attribute")}
        onAdd={fields.length < MOST.fields && (() => setAsked("attribute"))}
      >
        {fields.length > 0 && (
          <AttributeList
            label={t("attributesOf", { name: label })}
            owner={owner}
            fields={fields}
            open={search.get("at") ?? undefined}
            onOpen={show}
          />
        )}
      </PartOf>
      <PartOf
        title={t("actions")}
        {...(grantedActions.length === 0 && { hint: t("actionsHint") })}
        add={t("action")}
        onAdd={grantedActions.length < MOST.actions && (() => setAsked("action"))}
      >
        {grantedActions.length > 0 && (
          <SortableList
            label={t("actionsOf", { name: label })}
            items={grantedActions}
            name={(action) => action.label}
            onMove={(from, to) =>
              edit((document) => withActions(document, id, (actions) => moved(actions, from, to)))
            }
          >
            {(action, handle) => {
              const to = at.action({ templateId: id, actionId: action.id });
              return (
                <Row
                  key={action.id}
                  title={action.label}
                  detail={actionInWords(document, action, id)}
                  handle={handle}
                  open={linkTo(`${home}/${to}`)}
                  mark={<Mark wrong={findings.some((finding) => finding.to === to)} />}
                />
              );
            }}
          </SortableList>
        )}
      </PartOf>
      <Group>
        <Button
          icon={Trash2}
          onClick={() => {
            edit((document) => removeTemplate(document, id));
            onGone();
          }}
        >
          {t("delete")}
        </Button>
      </Group>
      <Dialog title={t("newAttribute", { name: label })} open={asked === "attribute"} onClose={close}>
        <NewAttribute
          ofItem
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
      <Dialog title={t("newAction", { name: label })} open={asked === "action"} onClose={close}>
        <NewAction templateId={id} onDone={add} />
      </Dialog>
    </div>
  );
}
