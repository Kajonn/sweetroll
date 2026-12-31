import { ArrowUp, EllipsisVertical, FilePlus, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "wouter";
import { Button, IconButton } from "../../../design/Button.tsx";
import { SelectField } from "../../../design/Field.tsx";
import { Group } from "../../../design/Frame.tsx";
import { List, Row } from "../../../design/List.tsx";
import { Dialog, Menu } from "../../../design/Overlay.tsx";
import { SortableList } from "../../../design/Sortable.tsx";
import { Empty, Section } from "../../../design/Surface.tsx";
import { texts } from "../../../i18n/texts.ts";
import { linkTo } from "../../../shell/links.tsx";
import { showOnSheet } from "../../document/add.ts";
import { moved, without } from "../../document/edit.ts";
import {
  addSection,
  addSheet,
  labelOf,
  missingFor,
  moveSheet,
  type Thing,
  withSheetOf,
} from "../../document/sheets.ts";
import type { Entity, Sheet, SheetSection } from "../../document/types.ts";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { NameField } from "../inputs.tsx";
import { Mark } from "../marks.tsx";
import { NewForm } from "../NewForm.tsx";
import { opener } from "../opener.tsx";
import { at } from "../places.ts";
import { SectionEditor } from "../sheet/SectionEditor.tsx";

const t = texts("sheetArea", {
  nobody: "Whose sheet is it?",
  nobodyText: "Add a kind of character first. It gets a sheet with its attributes.",
  toAttributes: "Go to Attributes",
  none: "There is no sheet yet",
  noneText: "A sheet is what players see of their character, in sections.",
  sheet: "Sheet",
  another: "Another sheet",
  newSheet: "New sheet",
  of: "Sheet {name}",
  section: "Section",
  sectionOf: "Section of {name}",
  newSection: "New section of {name}",
  sections: "Sections of {name}",
  noSections: "This sheet has no sections yet",
  nothing: "Empty",
  some: "{names} and {count} more",
  more: "More for {name}",
  edit: "Name and characters",
  editTitle: "About the sheet {name}",
  up: "Move up",
  delete: "Delete",
  done: "Done",
  who: "Characters",
  missing: "Not on the sheet",
  missingOf: "Not on the sheet of {name}",
  missingText: "Players do not see these. Put them where they belong.",
  into: "Put them in",
  intoPlace: "{sheet}: {section}",
  place: "Put {name} on the sheet",
  all: "Put all on the sheet",
});

const MOST = { sheets: 32, sections: 64 } as const;
const FEW = 4;

export default function SheetArea() {
  const { document, edit, home } = useBuilder();
  const { sheets, entities } = document;
  const [adding, setAdding] = useState(false);
  if (entities.length === 0)
    return (
      <Empty title={t("nobody")} action={linkTo(`${home}/attributes`)(t("toAttributes"))}>
        {t("nobodyText")}
      </Empty>
    );
  const add = sheets.length < MOST.sheets && (
    <Button icon={FilePlus} look={sheets.length === 0 ? "primary" : "plain"} onClick={() => setAdding(true)}>
      {t(sheets.length === 0 ? "sheet" : "another")}
    </Button>
  );
  return (
    <>
      {sheets.length === 0 && (
        <Empty title={t("none")} action={add}>
          {t("noneText")}
        </Empty>
      )}
      {sheets.map((sheet, index) => (
        <OneSheet key={sheet.id} sheet={sheet} index={index} />
      ))}
      {entities.map((entity) => (
        <Missing key={entity.id} entity={entity} />
      ))}
      {sheets.length > 0 && <Group>{add}</Group>}
      <Dialog title={t("newSheet")} open={adding} onClose={() => setAdding(false)}>
        <NewSheet
          onDone={(name, entityId) => {
            edit((document) => addSheet(document, { name, entityId, section: name }).document);
            setAdding(false);
          }}
        />
      </Dialog>
    </>
  );
}

/** One sheet with its sections. The one that is edited opens in its row. */
function OneSheet({ sheet, index }: { sheet: Sheet; index: number }) {
  const { document, edit, findings } = useBuilder();
  const [search, setSearch] = useSearchParams();
  const [asked, setAsked] = useState<"section" | "edit">();
  const { id, label, sections, targetEntityId } = sheet;
  const open = search.get("at");
  const show = (sectionId: string | undefined) =>
    setSearch(sectionId === undefined ? {} : { at: sectionId }, { replace: true });
  const close = () => setAsked(undefined);
  const detailOf = ({ elements }: SheetSection): string => {
    const names = elements.map((element) => labelOf(document, targetEntityId, element));
    if (names.length === 0) return t("nothing");
    const count = names.length - FEW;
    const first = names.slice(0, FEW).join(", ");
    return count > 0 ? t("some", { names: first, count }) : first;
  };
  const up = {
    label: t("up"),
    icon: ArrowUp,
    onSelect: () => edit((document) => ({ ...document, sheets: moved(document.sheets, index, index - 1) })),
  };
  return (
    <Section
      title={label}
      label={t("of", { name: label })}
      aside={
        <div className={styles.pair}>
          {sections.length < MOST.sections && (
            <Button
              icon={Plus}
              aria-label={t("sectionOf", { name: label })}
              onClick={() => setAsked("section")}
            >
              {t("section")}
            </Button>
          )}
          <Menu
            label={t("more", { name: label })}
            icon={EllipsisVertical}
            items={[
              { label: t("edit"), icon: Pencil, onSelect: () => setAsked("edit") },
              ...(index > 0 ? [up] : []),
              {
                label: t("delete"),
                icon: Trash2,
                danger: true,
                onSelect: () => edit((document) => ({ ...document, sheets: without(document.sheets, id) })),
              },
            ]}
          />
        </div>
      }
    >
      {sections.length === 0 ? (
        <Empty title={t("noSections")} />
      ) : (
        <SortableList
          label={t("sections", { name: label })}
          items={sections}
          name={(section) => section.label}
          onMove={(from, to) =>
            edit((document) =>
              withSheetOf(document, id, (sheet) => ({ ...sheet, sections: moved(sheet.sections, from, to) })),
            )
          }
        >
          {(section, handle) => {
            const isOpen = open === section.id;
            return (
              <Row
                key={section.id}
                title={section.label}
                detail={detailOf(section)}
                handle={handle}
                mark={<Mark wrong={findings.some(({ to }) => to === at.section(section.id))} />}
                open={opener({ open: isOpen, onToggle: () => show(isOpen ? undefined : section.id) })}
              >
                {isOpen && <SectionEditor sheet={sheet} section={section} onGone={() => show(undefined)} />}
              </Row>
            );
          }}
        </SortableList>
      )}
      <Dialog title={t("newSection", { name: label })} open={asked === "section"} onClose={close}>
        <NewForm
          onDone={(name) => {
            let made = "";
            edit((document) => {
              const { document: next, sectionId } = addSection(document, id, name);
              made = sectionId;
              return next;
            });
            close();
            show(made);
          }}
        />
      </Dialog>
      <Dialog
        title={t("editTitle", { name: label })}
        open={asked === "edit"}
        onClose={close}
        actions={<Button onClick={close}>{t("done")}</Button>}
      >
        <NameField
          value={label}
          onChange={(label) =>
            edit((document) => withSheetOf(document, id, (sheet) => ({ ...sheet, label })), `${id} label`)
          }
        />
        <Whose
          value={targetEntityId}
          onChange={(entityId) => edit((document) => moveSheet(document, id, entityId))}
        />
      </Dialog>
    </Section>
  );
}

function NewSheet({ onDone }: { onDone: (name: string, entityId: string) => void }) {
  const [entityId, setEntityId] = useState(useBuilder().document.entities[0]?.id ?? "");
  return (
    <NewForm onDone={(name) => onDone(name, entityId)}>
      <Whose value={entityId} onChange={setEntityId} />
    </NewForm>
  );
}

function Whose({ value, onChange }: { value: string; onChange: (entityId: string) => void }) {
  const { entities } = useBuilder().document;
  if (entities.length < 2) return null;
  return (
    <SelectField label={t("who")} value={value} onChange={(event) => onChange(event.target.value)}>
      {entities.map(({ id, label }) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </SelectField>
  );
}

/** What players of a kind of character do not see, to be put on the sheet with one press. */
function Missing({ entity: { id: entityId, label } }: { entity: Entity }) {
  const { document, edit } = useBuilder();
  const [chosen, setChosen] = useState("");
  const missing = missingFor(document, entityId);
  if (missing.length === 0) return null;
  const sheets = document.sheets.filter(({ targetEntityId }) => targetEntityId === entityId);
  const places = sheets.flatMap(({ label: sheet, sections }) =>
    sections.map(({ id, label: section }) => ({
      id,
      label: sheets.length > 1 ? t("intoPlace", { sheet, section }) : section,
    })),
  );
  const into = places.find(({ id }) => id === chosen)?.id ?? places[0]?.id;
  const put = (things: readonly Thing[]) =>
    edit((document) => things.reduce((next, thing) => showOnSheet(next, entityId, thing, into), document));
  const title = document.entities.length > 1 ? t("missingOf", { name: label }) : t("missing");
  return (
    <Section title={title}>
      <p className={styles.quiet}>{t("missingText")}</p>
      {places.length > 1 && (
        <SelectField label={t("into")} value={into} onChange={(event) => setChosen(event.target.value)}>
          {places.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </SelectField>
      )}
      <List label={title}>
        {missing.map(({ thing, label: name }) => (
          <Row
            key={JSON.stringify(thing)}
            title={name}
            after={<IconButton icon={Plus} label={t("place", { name })} onClick={() => put([thing])} />}
          />
        ))}
      </List>
      {missing.length > 1 && (
        <Group>
          <Button onClick={() => put(missing.map(({ thing }) => thing))}>{t("all")}</Button>
        </Group>
      )}
    </Section>
  );
}
