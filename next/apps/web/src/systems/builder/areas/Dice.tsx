import { ArrowLeft, Dices, EyeOff, Layers, Plus, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useLocation, useParams } from "wouter";
import { Button } from "../../../design/Button.tsx";
import { TextField } from "../../../design/Field.tsx";
import { Group } from "../../../design/Frame.tsx";
import { List, Row } from "../../../design/List.tsx";
import { Dialog } from "../../../design/Overlay.tsx";
import { Badge, Empty, Section } from "../../../design/Surface.tsx";
import { texts } from "../../../i18n/texts.ts";
import { IconLink, linkTo } from "../../../shell/links.tsx";
import { addAction, addDeck, addDie } from "../../document/actions.ts";
import { actionInWords } from "../../document/roll-words.ts";
import type { SystemDocument } from "../../document/types.ts";
import { ActionEditor } from "../actions/ActionEditor.tsx";
import { DeckEditor } from "../actions/DeckEditor.tsx";
import { DieEditor } from "../actions/DieEditor.tsx";
import { NewAction } from "../actions/NewAction.tsx";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { AmountField } from "../inputs.tsx";
import { at } from "../places.ts";

const t = texts("diceArea", {
  title: "Actions",
  none: "What do players do with a button?",
  noneText: "A roll, a rest, or something that uses up a resource. Each action is a button on the sheet.",
  action: "Action",
  newAction: "New action",
  hidden: "On no sheet",
  problem: "Problem",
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
  name: "Name",
  needed: "Give it a name.",
  add: "Add",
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

const isOnSomeSheet = ({ sheets }: SystemDocument, actionId: string): boolean =>
  sheets.some(({ sections }) =>
    sections.some(({ elements }) =>
      elements.some((element) => element.kind === "action" && element.actionId === actionId),
    ),
  );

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
              const isWrong = findings.some(({ to }) => to === at.action({ actionId: action.id }));
              return (
                <Row
                  key={action.id}
                  title={action.label}
                  detail={actionInWords(document, action)}
                  open={open(action.id)}
                  mark={
                    isWrong ? (
                      <Badge tone="danger" icon={TriangleAlert}>
                        {t("problem")}
                      </Badge>
                    ) : (
                      !isOnSomeSheet(document, action.id) && (
                        <Badge tone="warn" icon={EyeOff}>
                          {t("hidden")}
                        </Badge>
                      )
                    )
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
          onDone={(wanted, entityId) =>
            make((document) => {
              const { document: next, actionId: id } = addAction(document, wanted, { entityId });
              return { document: next, id };
            })
          }
        />
      </Dialog>
      <Dialog title={t("newDeck")} open={asked === "deck"} onClose={close}>
        <Named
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
        <Named
          sides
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

function Named({
  sides: hasSides = false,
  onDone,
}: {
  sides?: boolean;
  onDone: (name: string, sides: number) => void;
}) {
  const [name, setName] = useState("");
  const [sides, setSides] = useState(6);
  const [empty, setEmpty] = useState(false);
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() === "") return setEmpty(true);
        onDone(name.trim(), sides);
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
      {hasSides && (
        <AmountField label={t("sidesLabel")} whole min={1} max={20} value={sides} onChange={setSides} />
      )}
      <Button look="primary" submit wide>
        {t("add")}
      </Button>
    </form>
  );
}
