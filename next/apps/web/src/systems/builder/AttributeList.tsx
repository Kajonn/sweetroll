import { Row } from "../../design/List.tsx";
import { SortableList } from "../../design/Sortable.tsx";
import { texts } from "../../i18n/texts.ts";
import { moved, withFields } from "../document/edit.ts";
import { isShown, thingOf } from "../document/sheets.ts";
import type { Field, Owner } from "../document/types.ts";
import { AttributeEditor } from "./AttributeEditor.tsx";
import { detailOf } from "./attributes.ts";
import { useBuilder } from "./BuilderContext.ts";
import { Mark } from "./marks.tsx";
import { opener } from "./opener.tsx";
import { at } from "./places.ts";

const t = texts("attributeList", { hidden: "Not on the sheet" });

/** The attributes of a kind of character or of an item. The one that is edited opens in its row. */
export function AttributeList({
  label,
  owner,
  fields,
  open,
  onOpen,
}: {
  label: string;
  owner: Owner;
  fields: readonly Field[];
  /** The ID of the one that is open. */
  open: string | undefined;
  onOpen: (fieldId: string | undefined) => void;
}) {
  const { document, edit, findings } = useBuilder();
  return (
    <SortableList
      label={label}
      items={fields}
      name={(field) => field.label}
      onMove={(from, to) =>
        edit((document) => withFields(document, owner, (fields) => moved(fields, from, to)))
      }
    >
      {(field, handle) => {
        const isOpen = open === field.id;
        const isHidden = owner.kind === "entity" && !isShown(document, thingOf(field), owner.id);
        return (
          <Row
            key={field.id}
            title={field.label}
            detail={detailOf(document, owner, field)}
            handle={handle}
            mark={
              <Mark
                wrong={findings.some(({ to }) => to === at.attribute(owner, field.id))}
                hidden={isHidden && t("hidden")}
              />
            }
            open={opener({ open: isOpen, onToggle: () => onOpen(isOpen ? undefined : field.id) })}
          >
            {isOpen && <AttributeEditor owner={owner} field={field} onGone={() => onOpen(undefined)} />}
          </Row>
        );
      }}
    </SortableList>
  );
}
