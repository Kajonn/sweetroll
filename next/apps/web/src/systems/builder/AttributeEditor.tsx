import { Eye, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "../../design/Button.tsx";
import { SelectField } from "../../design/Field.tsx";
import { Group } from "../../design/Frame.tsx";
import { More } from "../../design/More.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { Notice } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { showOnSheet } from "../document/add.ts";
import { fieldsOf, withField } from "../document/edit.ts";
import { idsOf } from "../document/ids.ts";
import { changeKind } from "../document/kinds.ts";
import { removeField } from "../document/remove.ts";
import { renameField } from "../document/rename.ts";
import type { Field, FieldKind, Owner } from "../document/types.ts";
import { formulaUses } from "../document/uses.ts";
import { readersOfField } from "../document/words.ts";
import { isOnSheet, KINDS, kindName } from "./attributes.ts";
import { useBuilder } from "./BuilderContext.ts";
import styles from "./builder.module.css";
import { IdentifierField, NameField } from "./inputs.tsx";
import { at } from "./places.ts";
import { Counts, MoreSettings, Settings } from "./AttributeSettings.tsx";

const t = texts("attributeEditor", {
  kind: "Kind",
  more: "More settings",
  readBy: "Read by {names}.",
  show: "Show it on the sheet",
  delete: "Delete",
  deleteSure: "Delete {name}?",
  deleteText: "These formulas read it, and have a problem until you change them: {names}.",
  keep: "Keep it",
});

/** Everything about one attribute of a kind of character or of an item. */
export function AttributeEditor({
  owner,
  field,
  onGone,
}: {
  owner: Owner;
  field: Field;
  onGone: () => void;
}) {
  const { document, edit, findings, isExtension } = useBuilder();
  const [asked, setAsked] = useState(false);
  const readers = readersOfField(document, owner, field.id, formulaUses(document));
  const names = readers.join(", ");
  const place = at.attribute(owner, field.id);
  const problems = findings.filter(({ to, expressionId }) => to === place && expressionId === undefined);
  const set = (change: Partial<Field>, about?: string) =>
    edit(
      (document) => withField(document, owner, field.id, (before) => ({ ...before, ...change }) as Field),
      about && `${place} ${about}`,
    );
  const remove = () => {
    edit((document) => removeField(document, owner, field.id));
    onGone();
  };
  const known = KINDS.includes(field.kind as (typeof KINDS)[number]);
  return (
    <div className={styles.editor}>
      {problems.map(({ message }) => (
        <Notice key={message} tone="danger" title={message} />
      ))}
      <NameField value={field.label} onChange={(label) => set({ label }, "label")} />
      <SelectField
        label={t("kind")}
        value={field.kind}
        onChange={(event) =>
          edit((document) => changeKind(document, owner, field.id, event.target.value as FieldKind))
        }
      >
        {[...KINDS, ...(known ? [] : [field.kind])].map((kind) => (
          <option key={kind} value={kind}>
            {kindName(kind)}
          </option>
        ))}
      </SelectField>
      <Settings owner={owner} field={field} set={set} />
      <More label={t("more")}>
        <MoreSettings field={field} set={set} />
        {owner.kind === "template" && !isExtension && <Counts owner={owner} field={field} />}
        <IdentifierField
          value={field.id}
          taken={idsOf(fieldsOf(document, owner))}
          onChange={(to) => {
            edit((document) => renameField(document, owner, { from: field.id, to }));
            onGone();
          }}
        />
      </More>
      {names !== "" && <p className={styles.quiet}>{t("readBy", { names })}</p>}
      <Group>
        {owner.kind === "entity" && !isOnSheet(document, owner.id, field.id) && (
          <Button
            icon={Eye}
            onClick={() =>
              edit((document) =>
                showOnSheet(
                  document,
                  owner.id,
                  field.kind === "resource"
                    ? { kind: "resource", resourceId: field.id }
                    : { kind: "field", fieldId: field.id },
                ),
              )
            }
          >
            {t("show")}
          </Button>
        )}
        <Button icon={Trash2} onClick={() => (names === "" ? remove() : setAsked(true))}>
          {t("delete")}
        </Button>
      </Group>
      <Dialog
        title={t("deleteSure", { name: field.label })}
        open={asked}
        onClose={() => setAsked(false)}
        actions={
          <>
            <Button onClick={() => setAsked(false)}>{t("keep")}</Button>
            <Button look="danger" onClick={remove}>
              {t("delete")}
            </Button>
          </>
        }
      >
        <p>{t("deleteText", { names })}</p>
      </Dialog>
    </div>
  );
}
