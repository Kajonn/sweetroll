import {
  Backpack,
  Drama,
  Eye,
  EyeOff,
  Images,
  Lightbulb,
  LibraryBig,
  Mail,
  MonitorSmartphone,
  NotebookText,
  Plus,
  ScrollText,
  Settings,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { Button, IconButton } from "../Button.tsx";
import { Columns, PageHead } from "../Frame.tsx";
import { List, Row } from "../List.tsx";
import { Resource } from "../Resource.tsx";
import { RollButton } from "../Roll.tsx";
import { Badge, Notice, Portrait, Section } from "../Surface.tsx";
import type { Stories } from "../stories/story.ts";
import { link, nothing, Screen, TwoViews } from "./parts.tsx";
import styles from "./wireframes.module.css";

const Head = ({ detail }: { detail: string }) => (
  <PageHead
    title="The Ninth Gate"
    detail={<span>{detail}</span>}
    actions={<IconButton look="plain" icon={MonitorSmartphone} label="Displays: 1 connected" />}
  />
);

const Health = ({ current, max, name = "Health" }: { current: number; max: number; name?: string }) => (
  <Resource
    dense
    name={name}
    current={current}
    min={0}
    max={max}
    step={1}
    onAdjust={nothing}
    onSet={nothing}
  />
);

const Hidden = () => (
  <Badge tone="warn" icon={EyeOff}>
    GM only
  </Badge>
);

const LatestRolls = () => (
  <Section title="Latest rolls">
    <List label="Latest rolls">
      <Row title="Rowan: Test Might" detail="19 · Success" open={link} />
      <Row title="Marsh hound: Strike" detail="11 · Miss" open={link} mark={<Hidden />} />
      <Row title="Ash: Ash spear, damage" detail="6" open={link} />
    </List>
  </Section>
);

const Scene = () => (
  <Section title="Scene" aside={<Badge icon={Eye}>On the table display</Badge>}>
    <div className={styles.map} role="img" aria-label="The mill, partly under fog">
      <span
        className={styles.token}
        style={{ insetInlineStart: "24%", insetBlockStart: "44%", background: "#224b40" }}
      />
      <span
        className={styles.token}
        style={{ insetInlineStart: "38%", insetBlockStart: "58%", background: "#795213" }}
      />
      <span className={styles.fog} />
    </div>
    <div className={styles.pair}>
      <Button look="primary">Open the mill</Button>
      <Button>Other scenes</Button>
    </div>
  </Section>
);

const Setup = ({
  icon: Icon,
  title,
  detail,
  mark,
}: {
  icon: typeof Users;
  title: string;
  detail: string;
  mark?: ReactNode;
}) => <Row title={title} detail={detail} before={<Icon size={22} aria-hidden />} open={link} mark={mark} />;

export default {
  title: "Wireframe campaign",
  screen: true,
  stories: {
    "GM session": () => (
      <Screen at="Campaigns">
        <Head detail="You run this campaign · 4 players" />
        <TwoViews names={["Session", "Prepare"]} at="Session" />
        <Columns
          main={
            <>
              <Section title="Party">
                <List label="Party">
                  <Row title="Rowan" detail="Mika" before={<Portrait name="Rowan" size="s" />} open={link}>
                    <div className={styles.dense}>
                      <Health current={12} max={18} />
                      <Health name="Grit" current={3} max={5} />
                    </div>
                  </Row>
                  <Row title="Ash" detail="Noor" before={<Portrait name="Ash" size="s" />} open={link}>
                    <div className={styles.dense}>
                      <Health current={4} max={15} />
                      <Health name="Grit" current={0} max={5} />
                    </div>
                  </Row>
                </List>
              </Section>
              <Section title="Beasts" aside={<Button icon={Plus}>Add</Button>}>
                <List label="Beasts">
                  <Row
                    title="Marsh hound"
                    detail="Guard 12"
                    before={<Portrait name="Marsh hound" size="s" />}
                    open={link}
                  >
                    <div className={styles.dense}>
                      <Health current={7} max={9} />
                    </div>
                    <div className={styles.pair}>
                      <RollButton name="Strike" onRoll={nothing} onOptions={nothing} />
                      <RollButton name="Bite damage" onRoll={nothing} />
                    </div>
                  </Row>
                </List>
              </Section>
            </>
          }
          side={
            <>
              <Scene />
              <Section title="Notes" aside={<Button icon={Plus}>New</Button>}>
                <List label="Notes">
                  <Row
                    title="The miller's letter"
                    detail="Handout"
                    open={link}
                    after={<Button icon={Eye}>Reveal</Button>}
                  />
                  <Row
                    title="What sleeps below"
                    detail="GM only"
                    open={link}
                    after={<Button icon={Eye}>Reveal</Button>}
                  />
                  <Row
                    title="House rules"
                    detail="All players see it"
                    open={link}
                    after={<Button icon={EyeOff}>Hide</Button>}
                  />
                </List>
              </Section>
              <LatestRolls />
            </>
          }
        />
      </Screen>
    ),
    "GM prepare": () => (
      <Screen at="Campaigns">
        <Head detail="You run this campaign · 4 players" />
        <TwoViews names={["Session", "Prepare"]} at="Prepare" />
        <Columns
          main={
            <Section title="The story">
              <List label="The story">
                <Setup icon={Drama} title="Characters" detail="4 player characters, 11 others" />
                <Setup icon={NotebookText} title="Notes and handouts" detail="23, of which players see 9" />
                <Setup icon={Images} title="Scenes" detail="5 scenes, 1 display" />
                <Setup icon={Backpack} title="Campaign items" detail="7 items made for this campaign" />
                <Setup
                  icon={Lightbulb}
                  title="Proposals"
                  detail="From your players"
                  mark={<Badge tone="warn">2 waiting</Badge>}
                />
                <Setup icon={ScrollText} title="Activity" detail="Every roll and change" />
              </List>
            </Section>
          }
          side={
            <Section title="The group">
              <List label="The group">
                <Setup icon={Users} title="Members" detail="You, 1 co-GM and 4 players" />
                <Setup icon={Mail} title="Invitations" detail="1 open, until Friday" />
                <Setup icon={LibraryBig} title="Rules and extensions" detail="Ember Trail 1.2.0" />
                <Setup icon={Settings} title="Settings" detail="Name, description, export, archive" />
              </List>
            </Section>
          }
        />
      </Screen>
    ),
    "Player's campaign": () => (
      <Screen at="Campaigns">
        <PageHead title="The Ninth Gate" detail={<span>Run by Sanna · you play Rowan</span>} />
        <Columns
          main={
            <>
              <Section title="Your characters" aside={<Button icon={Plus}>New</Button>}>
                <List label="Your characters">
                  <Row
                    title="Rowan"
                    detail="Health 12/18 · Grit 3/5"
                    before={<Portrait name="Rowan" />}
                    open={link}
                  />
                </List>
              </Section>
              <Notice
                title="Sanna made a character for you: Old Hedda"
                icon={Drama}
                action={<Button look="primary">Take over</Button>}
              />
              <Section title="Notes">
                <List label="Notes">
                  <Row title="The miller's letter" detail="Handout · new" open={link} />
                  <Row title="House rules" detail="Last month" open={link} />
                </List>
              </Section>
            </>
          }
          side={
            <>
              <LatestPlayerRolls />
              <Section title="The group">
                <List label="The group">
                  <Setup icon={Users} title="Members" detail="Sanna, Mika, Noor and 2 others" />
                  <Setup icon={Backpack} title="Campaign items" detail="7 items, or propose one" />
                </List>
              </Section>
            </>
          }
        />
      </Screen>
    ),
  },
} satisfies Stories;

function LatestPlayerRolls() {
  return (
    <Section title="Latest rolls">
      <List label="Latest rolls">
        <Row title="Rowan: Test Might" detail="19 · Success" open={link} />
        <Row title="Ash: Ash spear, damage" detail="6" open={link} />
      </List>
    </Section>
  );
}
