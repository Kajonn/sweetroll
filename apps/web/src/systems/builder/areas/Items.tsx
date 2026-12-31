import { ArrowLeft, Plus } from "lucide-react";
import { useState } from "react";
import { useLocation, useParams } from "wouter";
import { Button } from "../../../design/Button.tsx";
import { CheckField, SelectField, TextField } from "../../../design/Field.tsx";
import { List, Row } from "../../../design/List.tsx";
import { Dialog } from "../../../design/Overlay.tsx";
import { Empty, Section } from "../../../design/Surface.tsx";
import { texts } from "../../../i18n/texts.ts";
import { IconLink, linkTo } from "../../../shell/links.tsx";
import { addTemplate } from "../../document/add.ts";
import { actionAt } from "../../document/edit.ts";
import { addSlot, hasPlace, type ItemKind } from "../../document/items.ts";
import { isShown } from "../../document/sheets.ts";
import type { Slot, SystemDocument, Template } from "../../document/types.ts";
import { ActionEditor } from "../actions/ActionEditor.tsx";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { ItemEditor } from "../items/ItemEditor.tsx";
import { ITEM_KINDS, itemKindName, itemKindsName } from "../items/kinds.ts";
import { PlaceEditor } from "../items/PlaceEditor.tsx";
import { Mark } from "../marks.tsx";
import { NewForm } from "../NewForm.tsx";
import { at } from "../places.ts";

const t = texts("itemsArea", {
  title: "Items",
  none: "What can characters carry or learn?",
  noneText: "Equipment, spells, abilities and effects that players add to their sheets.",
  item: "Item",
  newItem: "New item",
  kind: "Kind",
  makePlace: "Add the place “{name}” to the sheet",
  makePlaceHint: "No sheet has a place for this kind yet.",
  find: "Find",
  nothing: "Nothing has this name",
  detail: "{kind}: {actions}",
  homeless: "No place for it",
  places: "Places for items",
  placesText: "Where items stand on a sheet, such as a backpack or a spell book.",
  place: "Place",
  newPlace: "New place for items",
  holds: "What goes in",
  holdsUpTo: "{kinds}, {most} at most",
  hidden: "On no sheet",
  back: "All items",
  backTo: "Back to {name}",
});

const MOST = { items: 128, places: 64 } as const;
/** From here on it is quicker to type a few letters than to look through the list. */
const MANY = 8;

export default function Items() {
  const { document, home, extension } = useBuilder();
  const { item: id, part } = useParams<{ item?: string; part?: string }>();
  const [, go] = useLocation();
  const list = `${home}/items`;
  const leave = () => go(list, { replace: true });
  const item = document.templates.find((one) => one.id === id);
  const place = extension ? undefined : document.slots.find((one) => one.id === id);
  const back = <IconLink to={list} icon={ArrowLeft} label={t("back")} />;
  if (item) {
    const action =
      part === undefined ? undefined : actionAt(document, { templateId: item.id, actionId: part });
    if (action === undefined)
      return (
        <Section title={item.label} before={back}>
          <ItemEditor key={item.id} item={item} onGone={leave} />
        </Section>
      );
    const home = `${list}/${item.id}`;
    return (
      <Section
        title={action.label}
        before={<IconLink to={home} icon={ArrowLeft} label={t("backTo", { name: item.label })} />}
      >
        <ActionEditor
          place={{ templateId: item.id, actionId: action.id }}
          onGone={() => go(home, { replace: true })}
        />
      </Section>
    );
  }
  if (place)
    return (
      <Section title={place.label} before={back}>
        <PlaceEditor place={place} onGone={leave} />
      </Section>
    );
  return <Overview />;
}

const detailOfItem = ({ kind, grantedActions }: Template): string =>
  grantedActions.length === 0
    ? itemKindName(kind)
    : t("detail", {
        kind: itemKindName(kind),
        actions: grantedActions.map(({ label }) => label).join(", "),
      });

const detailOfPlace = ({ accepts, maxEntries }: Slot): string => {
  const kinds = accepts.map((kind) => itemKindsName(kind)).join(", ");
  return maxEntries === undefined ? kinds : t("holdsUpTo", { kinds, most: maxEntries });
};

function Overview() {
  const { document, edit, findings, home, extension } = useBuilder();
  const [asked, setAsked] = useState<"item" | "place">();
  const [text, setText] = useState("");
  const [, go] = useLocation();
  const { templates, slots } = document;
  const close = () => setAsked(undefined);
  /** Changes the draft and opens what is new in it. */
  const make = (change: (document: SystemDocument) => { document: SystemDocument; id: string }) => {
    let made = "";
    edit((document) => {
      const next = change(document);
      made = next.id;
      return next.document;
    });
    go(`${home}/items/${made}`);
  };
  const wanted = text.trim().toLocaleLowerCase();
  const found = templates.filter(({ label }) => label.toLocaleLowerCase().includes(wanted));
  const add = templates.length + (extension?.base.templates.length ?? 0) < MOST.items && (
    <Button icon={Plus} look={templates.length === 0 ? "primary" : "plain"} onClick={() => setAsked("item")}>
      {t("item")}
    </Button>
  );
  return (
    <>
      {templates.length === 0 ? (
        <Empty title={t("none")} action={add}>
          {t("noneText")}
        </Empty>
      ) : (
        <Section title={t("title")} aside={add}>
          {templates.length > MANY && (
            <TextField
              label={t("find")}
              type="search"
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          )}
          {found.length === 0 && <Empty title={t("nothing")} />}
          {found.length > 0 && (
            <List label={t("title")}>
              {found.map((item) => {
                const { id, label, kind } = item;
                const isWrong = findings.some(
                  ({ to }) => /[^/?]+/.exec(to.slice("items/".length))?.[0] === id,
                );
                return (
                  <Row
                    key={id}
                    title={label}
                    detail={detailOfItem(item)}
                    open={linkTo(`${home}/${at.item(id)}`)}
                    mark={<Mark wrong={isWrong} hidden={!hasPlace(document, kind) && t("homeless")} />}
                  />
                );
              })}
            </List>
          )}
        </Section>
      )}
      {!extension && (
        <Section
          title={t("places")}
          aside={
            slots.length < MOST.places && (
              <Button icon={Plus} onClick={() => setAsked("place")}>
                {t("place")}
              </Button>
            )
          }
        >
          {slots.length === 0 ? (
            <p className={styles.quiet}>{t("placesText")}</p>
          ) : (
            <List label={t("places")}>
              {slots.map((slot) => (
                <Row
                  key={slot.id}
                  title={slot.label}
                  detail={detailOfPlace(slot)}
                  open={linkTo(`${home}/${at.item(slot.id)}`)}
                  mark={
                    <Mark
                      wrong={false}
                      hidden={!isShown(document, { kind: "slot", slotId: slot.id }) && t("hidden")}
                    />
                  }
                />
              ))}
            </List>
          )}
        </Section>
      )}
      <Dialog title={t("newItem")} open={asked === "item"} onClose={close}>
        <NewItem
          onDone={({ name, kind, place }) =>
            make((document) => {
              const { document: next, templateId: id } = addTemplate(document, {
                name,
                kind,
                base: extension?.base.templates,
              });
              if (!place) return { document: next, id };
              return { document: addSlot(next, { name: itemKindsName(kind), accepts: [kind] }).document, id };
            })
          }
        />
      </Dialog>
      <Dialog title={t("newPlace")} open={asked === "place"} onClose={close}>
        <NewPlace
          onDone={(name, kind) =>
            make((document) => {
              const { document: next, slotId: id } = addSlot(document, { name, accepts: [kind] });
              return { document: next, id };
            })
          }
        />
      </Dialog>
    </>
  );
}

function NewItem({ onDone }: { onDone: (wanted: { name: string; kind: ItemKind; place: boolean }) => void }) {
  const { document, extension } = useBuilder();
  const [kind, setKind] = useState<ItemKind>("item");
  const [place, setPlace] = useState(true);
  const needsPlace = !extension && !hasPlace(document, kind);
  return (
    <NewForm onDone={(name) => onDone({ name, kind, place: place && needsPlace })}>
      <KindField label={t("kind")} name={itemKindName} value={kind} onChange={setKind} />
      {needsPlace && (
        <CheckField
          label={t("makePlace", { name: itemKindsName(kind) })}
          hint={t("makePlaceHint")}
          checked={place}
          onChange={(event) => setPlace(event.target.checked)}
        />
      )}
    </NewForm>
  );
}

function NewPlace({ onDone }: { onDone: (name: string, kind: ItemKind) => void }) {
  const [kind, setKind] = useState<ItemKind>("item");
  return (
    <NewForm onDone={(name) => onDone(name, kind)}>
      <KindField label={t("holds")} name={itemKindsName} value={kind} onChange={setKind} />
    </NewForm>
  );
}

const KindField = ({
  label,
  name,
  value,
  onChange,
}: {
  label: string;
  name: (kind: ItemKind) => string;
  value: ItemKind;
  onChange: (kind: ItemKind) => void;
}) => (
  <SelectField label={label} value={value} onChange={(event) => onChange(event.target.value as ItemKind)}>
    {ITEM_KINDS.map((kind) => (
      <option key={kind} value={kind}>
        {name(kind)}
      </option>
    ))}
  </SelectField>
);
