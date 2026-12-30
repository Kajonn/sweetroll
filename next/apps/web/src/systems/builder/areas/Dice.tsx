import { ArrowLeft, Dices, Layers, Plus } from "lucide-react";
import { useState } from "react";
import { useLocation, useParams } from "wouter";
import { Button } from "../../../design/Button.tsx";
import { Group } from "../../../design/Frame.tsx";
import { List, Row } from "../../../design/List.tsx";
import { Dialog } from "../../../design/Overlay.tsx";
import { Empty, Section } from "../../../design/Surface.tsx";
import { texts } from "../../../i18n/texts.ts";
import { IconLink, linkTo } from "../../../shell/links.tsx";
import { addDeck, addDie } from "../../document/actions.ts";
import { actionInWords } from "../../document/roll-words.ts";
import { isShown } from "../../document/sheets.ts";
import type { SystemDocument } from "../../document/types.ts";
import { ActionEditor } from "../actions/ActionEditor.tsx";
import { DeckEditor } from "../actions/DeckEditor.tsx";
import { DieEditor } from "../actions/DieEditor.tsx";
import { NewAction } from "../actions/NewAction.tsx";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { AmountField } from "../inputs.tsx";
import { Mark } from "../marks.tsx";
import { NewForm } from "../NewForm.tsx";
import { at } from "../places.ts";

const t = texts("diceArea", {
  title: "Actions",
  none: "What do players do with a button?",
  noneText: "A roll, a rest, or something that uses up a resource. Each action is a button on the sheet.",
  action: "Action",
  newAction: "New action",
  hidden: "On no sheet",
  decks: "Decks of cards",
  deck: "Deck of cards",
  newDeck: "New deck of cards",
  cards: { one: "{count} card", other: "{count} cards" },
  cardsOf: "Cards of {name}",
  firstCard: "Card 1",
  dice: "Dice of this system",
  die: "Die with your own sides",
  newDie: "New die with your own sides",
  sides: { one: "{count} side", other: "{count} sides" },
  sidesLabel: "How many sides",
  moreDice: "Cards and dice of your own",
  moreDiceText: "Most systems need neither. Dice with numbers on their sides are there already.",
  back: "All actions",
});

const MOST = { decks: 4, dice: 16 } as const;

export default function DiceArea() {
  const { document, home } = useBuilder();
  const { item } = useParams<{ item?: string }>();
  const [, go] = useLocation();
  const list = `${home}/dice`;
  const leave = () => go(list, { replace: true });
  const action = document.actions.find(({ id }) => id === item);
  const deck = document.decks?.find(({ id }) => id === item);
  const die = document.dice?.find(({ id }) => id === item);
  const shown = action ?? deck ?? die;
  if (shown === undefined) return <Overview />;
  return (
    <Section title={shown.label} before={<IconLink to={list} icon={ArrowLeft} label={t("back")} />}>
      {action && <ActionEditor place={{ actionId: action.id }} onGone={leave} />}
      {deck && <DeckEditor deck={deck} onGone={leave} />}
      {die && <DieEditor die={die} onGone={leave} />}
    </Section>
  );
}

function Overview() {
  const { document, edit, findings, home } = useBuilder();
  const [asked, setAsked] = useState<"action" | "deck" | "die">();
  const [, go] = useLocation();
  const { actions, decks = [], dice = [] } = document;
  const close = () => setAsked(undefined);
  const open = (id: string) => linkTo(`${home}/dice/${id}`);
  /** Changes the draft and opens what is new in it. */
  const make = (change: (document: SystemDocument) => { document: SystemDocument; id: string }) => {
    let made = "";
    edit((document) => {
      const next = change(document);
      made = next.id;
      return next.document;
    });
    go(`${home}/dice/${made}`);
  };
  const add = (
    <Button icon={Plus} look={actions.length === 0 ? "primary" : "plain"} onClick={() => setAsked("action")}>
      {t("action")}
    </Button>
  );
  const addDeckButton = decks.length < MOST.decks && (
    <Button icon={Layers} onClick={() => setAsked("deck")}>
      {t("deck")}
    </Button>
  );
  const addDieButton = dice.length < MOST.dice && (
    <Button icon={Dices} onClick={() => setAsked("die")}>
      {t("die")}
    </Button>
  );
  return (
    <>
      {actions.length === 0 ? (
        <Empty title={t("none")} action={add}>
          {t("noneText")}
        </Empty>
      ) : (
        <Section title={t("title")} aside={add}>
          <List label={t("title")}>
            {actions.map((action) => {
              const { id, label } = action;
              return (
                <Row
                  key={id}
                  title={label}
                  detail={actionInWords(document, action)}
                  open={open(id)}
                  mark={
                    <Mark
                      wrong={findings.some(({ to }) => to === at.action({ actionId: id }))}
                      hidden={!isShown(document, { kind: "action", actionId: id }) && t("hidden")}
                    />
                  }
                />
              );
            })}
          </List>
        </Section>
      )}
      <Section title={t("moreDice")}>
        {decks.length + dice.length === 0 && <p className={styles.quiet}>{t("moreDiceText")}</p>}
        {decks.length > 0 && (
          <List label={t("decks")}>
            {decks.map(({ id, label, datasetId }) => {
              const table = document.referenceData.find((table) => table.id === datasetId);
              const detail = t("cards", { count: table?.records.length ?? 0 });
              return <Row key={id} title={label} detail={detail} open={open(id)} />;
            })}
          </List>
        )}
        {dice.length > 0 && (
          <List label={t("dice")}>
            {dice.map(({ id, label, faces }) => (
              <Row key={id} title={label} detail={t("sides", { count: faces.length })} open={open(id)} />
            ))}
          </List>
        )}
        <Group>
          {addDeckButton}
          {addDieButton}
        </Group>
      </Section>
      <Dialog title={t("newAction")} open={asked === "action"} onClose={close}>
        <NewAction
          onDone={(making) =>
            make((document) => {
              const { document: next, actionId: id } = making(document);
              return { document: next, id };
            })
          }
        />
      </Dialog>
      <Dialog title={t("newDeck")} open={asked === "deck"} onClose={close}>
        <NewForm
          onDone={(name) =>
            make((document) => {
              const words = { name, cards: t("cardsOf", { name }), card: t("firstCard") };
              const { document: next, deckId: id } = addDeck(document, words);
              return { document: next, id };
            })
          }
        />
      </Dialog>
      <Dialog title={t("newDie")} open={asked === "die"} onClose={close}>
        <NewDie
          onDone={(name, sides) =>
            make((document) => {
              const { document: next, dieId: id } = addDie(document, { name, sides });
              return { document: next, id };
            })
          }
        />
      </Dialog>
    </>
  );
}

function NewDie({ onDone }: { onDone: (name: string, sides: number) => void }) {
  const [sides, setSides] = useState(6);
  return (
    <NewForm onDone={(name) => onDone(name, sides)}>
      <AmountField label={t("sidesLabel")} whole min={1} max={20} value={sides} onChange={setSides} />
    </NewForm>
  );
}
