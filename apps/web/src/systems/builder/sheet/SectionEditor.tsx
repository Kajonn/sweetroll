import { Trash2, X } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../design/Button.tsx";
import { SelectField } from "../../../design/Field.tsx";
import { Group } from "../../../design/Frame.tsx";
import { Row } from "../../../design/List.tsx";
import { SortableList } from "../../../design/Sortable.tsx";
import { texts } from "../../../i18n/texts.ts";
import { documentIds, idFor } from "../../document/ids.ts";
import {
  conditionsFor,
  labelOf,
  moveInSection,
  removeElement,
  removeSection,
  shows,
  shownWhen,
  type Thing,
  thingsFor,
  toSection,
  withElement,
  withSection,
} from "../../document/sheets.ts";
import type { Sheet, SheetElement, SheetSection } from "../../document/types.ts";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { NameField } from "../inputs.tsx";
import { opener } from "../opener.tsx";

const t = texts("sectionEditor", {
  inside: "In {name}",
  empty: "Nothing stands here yet.",
  add: "Add to the section",
  choose: "Choose",
  newHeading: "A heading",
  heading: "Heading",
  attributes: "Attributes",
  actions: "Actions",
  slots: "Places for items",
  field: "Attribute",
  resource: "Resource",
  action: "Action",
  slot: "Place for items",
  only: "{kind}, only with {name}",
  words: "What it says",
  level: "Size",
  large: "Large",
  small: "Small",
  when: "Show it",
  always: "Always",
  whenOn: "Only with {name}",
  move: "Section",
  moveTo: "{sheet}: {section}",
  remove: "Take it off the sheet",
  delete: "Delete the section",
});

/** What stands in one section of a sheet, and in which order. */
export function SectionEditor({
  sheet,
  section,
  onGone,
}: {
  sheet: Sheet;
  section: SheetSection;
  onGone: () => void;
}) {
  const { document, edit } = useBuilder();
  const [open, setOpen] = useState<string>();
  const { id, label, visibleWhen, elements } = section;
  const entityId = sheet.targetEntityId;
  const conditions = conditionsFor(document, entityId);
  const detailOf = ({ kind, visibleWhen }: SheetElement): string => {
    const name = conditions.find(({ id }) => id === visibleWhen)?.label;
    return name === undefined ? t(kind) : t("only", { kind: t(kind), name });
  };
  return (
    <div className={styles.editor}>
      <NameField
        value={label}
        onChange={(label) =>
          edit((document) => withSection(document, id, (one) => ({ ...one, label })), `${id} label`)
        }
      />
      <ShownWhen
        entityId={entityId}
        value={visibleWhen}
        onChange={(fieldId) =>
          edit((document) => withSection(document, id, (one) => shownWhen(one, fieldId)))
        }
      />
      {elements.length === 0 ? (
        <p className={styles.quiet}>{t("empty")}</p>
      ) : (
        <SortableList
          label={t("inside", { name: label })}
          items={elements}
          name={(element) => labelOf(document, entityId, element)}
          onMove={(from, to) => edit((document) => moveInSection(document, id, from, to))}
        >
          {(element, handle) => {
            const isOpen = open === element.id;
            return (
              <Row
                key={element.id}
                title={labelOf(document, entityId, element)}
                detail={detailOf(element)}
                handle={handle}
                open={opener({ open: isOpen, onToggle: () => setOpen(isOpen ? undefined : element.id) })}
              >
                {isOpen && <ElementEditor sheet={sheet} section={section} element={element} />}
              </Row>
            );
          }}
        </SortableList>
      )}
      <AddElement sheet={sheet} section={section} onAdded={setOpen} />
      <Group>
        <Button
          icon={Trash2}
          onClick={() => {
            edit((document) => removeSection(document, id));
            onGone();
          }}
        >
          {t("delete")}
        </Button>
      </Group>
    </div>
  );
}

const keyOf = (thing: Thing): string => JSON.stringify(thing);

/** Puts something at the end of the section: what the sheet does not show yet, or a heading. */
function AddElement({
  sheet,
  section,
  onAdded,
}: {
  sheet: Sheet;
  section: SheetSection;
  onAdded: (elementId: string) => void;
}) {
  const { document, edit } = useBuilder();
  const things = thingsFor(document, sheet.targetEntityId);
  const shown = sheet.sections.flatMap(({ elements }) => elements);
  const add = (thing: Thing | undefined) => {
    const name = thing === undefined ? t("heading") : `${Object.values(thing)[1]} element`;
    let made = "";
    edit((document) => {
      made = idFor(name, documentIds(document), "element");
      const element = (
        thing ? { ...thing, id: made } : { kind: "heading", id: made, text: t("heading"), level: 2 }
      ) as SheetElement;
      return withSection(document, section.id, (one) => ({ ...one, elements: [...one.elements, element] }));
    });
    // What it says comes next.
    if (thing === undefined) onAdded(made);
  };
  return (
    <SelectField
      label={t("add")}
      value=""
      onChange={(event) => {
        const { value } = event.target;
        add(value === "heading" ? undefined : (JSON.parse(value) as Thing));
      }}
    >
      <option value="" disabled>
        {t("choose")}
      </option>
      <option value="heading">{t("newHeading")}</option>
      {(["attributes", "actions", "slots"] as const).map((group) => {
        const free = things[group].filter(({ thing }) => !shown.some((element) => shows(element, thing)));
        return (
          free.length > 0 && (
            <optgroup key={group} label={t(group)}>
              {free.map(({ thing, label }) => (
                <option key={keyOf(thing)} value={keyOf(thing)}>
                  {label}
                </option>
              ))}
            </optgroup>
          )
        );
      })}
    </SelectField>
  );
}

function ElementEditor({
  sheet,
  section,
  element,
}: {
  sheet: Sheet;
  section: SheetSection;
  element: SheetElement;
}) {
  const { document, edit } = useBuilder();
  const { id } = element;
  const set = (change: (element: SheetElement) => SheetElement, about?: string) =>
    edit((document) => withElement(document, id, change), about && `${id} ${about}`);
  // On other sheets of the same characters it can stand just as well.
  const sheets = document.sheets.filter(({ targetEntityId }) => targetEntityId === sheet.targetEntityId);
  const places = sheets.flatMap(({ label: sheet, sections }) =>
    sections.map(({ id, label }) => ({
      id,
      label: sheets.length > 1 ? t("moveTo", { sheet, section: label }) : label,
    })),
  );
  return (
    <div className={styles.editor}>
      {element.kind === "heading" && (
        <>
          <NameField
            label={t("words")}
            value={element.text}
            onChange={(text) => set((one) => ({ ...one, text }) as SheetElement, "text")}
          />
          <SelectField
            label={t("level")}
            value={element.level}
            onChange={(event) => {
              const level = Number(event.target.value);
              set((one) => ({ ...one, level }) as SheetElement);
            }}
          >
            <option value={2}>{t("large")}</option>
            <option value={3}>{t("small")}</option>
          </SelectField>
        </>
      )}
      <ShownWhen
        entityId={sheet.targetEntityId}
        value={element.visibleWhen}
        onChange={(fieldId) => set((one) => shownWhen(one, fieldId))}
      />
      {places.length > 1 && (
        <SelectField
          label={t("move")}
          value={section.id}
          onChange={(event) => edit((document) => toSection(document, id, event.target.value))}
        >
          {places.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </SelectField>
      )}
      <Group>
        <Button icon={X} onClick={() => edit((document) => removeElement(document, id))}>
          {t("remove")}
        </Button>
      </Group>
    </div>
  );
}

/** Asked only where the characters have something that is on or off. */
function ShownWhen({
  entityId,
  value = "",
  onChange,
}: {
  entityId: string;
  value: string | undefined;
  onChange: (fieldId: string) => void;
}) {
  const conditions = conditionsFor(useBuilder().document, entityId);
  if (conditions.length === 0 && value === "") return null;
  return (
    <SelectField label={t("when")} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{t("always")}</option>
      {conditions.map(({ id, label }) => (
        <option key={id} value={id}>
          {t("whenOn", { name: label })}
        </option>
      ))}
      {value !== "" && !conditions.some(({ id }) => id === value) && <option value={value}>{value}</option>}
    </SelectField>
  );
}
