import {
  Archive,
  ArrowUpCircle,
  BookOpen,
  Copy,
  Download,
  EllipsisVertical,
  History,
  Image,
  Pencil,
  Plus,
  Swords,
  WifiOff,
} from "lucide-react";
import { Button, IconButton } from "../Button.tsx";
import { CheckField, NumberField, SelectField } from "../Field.tsx";
import { Columns, PageHead, Stack } from "../Frame.tsx";
import { List, Row, Stat, Stats } from "../List.tsx";
import { Dialog } from "../Overlay.tsx";
import { Resource } from "../Resource.tsx";
import { RollButton, RollResult } from "../Roll.tsx";
import { Badge, Notice, Portrait, Section } from "../Surface.tsx";
import { type SyncState, SyncStatus } from "../SyncStatus.tsx";
import type { Stories } from "../stories/story.ts";
import { link, nothing, Screen, Tray, TwoViews } from "./parts.tsx";
import styles from "./wireframes.module.css";

const Head = ({ sync = "saved" }: { sync?: SyncState }) => (
  <PageHead
    title="Rowan"
    before={<Portrait name="Rowan" />}
    detail={
      <>
        <span>Hero · Ember Trail</span>
        <SyncStatus state={sync} />
      </>
    }
    actions={<IconButton icon={EllipsisVertical} label="More for Rowan" />}
  />
);

const Hero = ({ pending = false }: { pending?: boolean }) => (
  <Section title="Hero">
    <Stats label="Attributes">
      <Stat label="Might" value={2} onEdit={nothing} editLabel="Change" />
      <Stat label="Grace" value={1} onEdit={nothing} editLabel="Change" />
      <Stat label="Level" value={3} />
      <Stat label="Guard" value={14} />
    </Stats>
    <Resource
      name="Health"
      current={pending ? 9 : 12}
      min={0}
      max={18}
      step={1}
      estimated={pending}
      onAdjust={nothing}
      onSet={nothing}
    />
    <Resource name="Grit" current={3} min={0} max={5} step={1} onAdjust={nothing} onSet={nothing} />
    <RollButton name="Test Might" onRoll={nothing} onOptions={nothing} />
    <div className={styles.pair}>
      <Button>Make camp</Button>
      <Button>Spend grit</Button>
    </div>
  </Section>
);

const Carried = () => (
  <>
    <Section title="Paths" aside={<IconButton look="plain" icon={Plus} label="Add a path" />}>
      <List label="Paths">
        <Row title="Warden" detail="Level 2" open={link} />
        <Row title="Scout" detail="Level 1" open={link} />
      </List>
    </Section>
    <Section title="Gear" aside={<IconButton look="plain" icon={Plus} label="Add gear" />}>
      <List label="Gear">
        <Row title="Ash spear" detail="Two hands" open={link}>
          <div className={styles.pair}>
            <RollButton name="Hit" onRoll={nothing} onOptions={nothing} />
            <RollButton name="Damage" onRoll={nothing} />
          </div>
        </Row>
        <Row title="Torch" detail="6 left" open={link} />
      </List>
    </Section>
    <Section title="Down" aside={<IconButton icon={Pencil} label="Change the notes" />}>
      <p>Owes the ferryman a favor. Do not go back to the mill before midsummer.</p>
    </Section>
  </>
);

const Result = () => (
  <RollResult
    name="Test Might"
    total={19}
    outcome="Success"
    dice={[{ face: "4", dropped: true }, { face: "17" }]}
    summary="+ 2 Might"
    actions={<Button>Push</Button>}
    onClose={nothing}
  />
);

const Recent = () => (
  <Section title="Latest rolls">
    <List label="Latest rolls">
      <Row title="Ash spear: hit" detail="16 · Hit · 2 minutes ago" open={link} />
      <Row title="Test Might" detail="7 · Failure · 10 minutes ago" open={link} />
    </List>
  </Section>
);

export default {
  title: "Wireframe sheet",
  screen: true,
  stories: {
    Play: () => (
      <Screen at="Characters">
        <Head />
        <TwoViews names={["Play", "Manage"]} at="Play" />
        <Columns
          main={
            <>
              <Hero />
              <Carried />
            </>
          }
          side={
            <div className={styles.wide}>
              <Stack>
                <Result />
                <Recent />
              </Stack>
            </div>
          }
        />
      </Screen>
    ),
    "After a roll": () => (
      <Screen at="Characters">
        <Head />
        <TwoViews names={["Play", "Manage"]} at="Play" />
        <Hero />
        <Carried />
        <Tray>
          <Result />
        </Tray>
      </Screen>
    ),
    "Roll options": () => (
      <Screen at="Characters">
        <Head />
        <TwoViews names={["Play", "Manage"]} at="Play" />
        <Hero />
        <Dialog
          title="Test Might"
          open
          onClose={nothing}
          actions={
            <Button look="primary" wide>
              Roll
            </Button>
          }
        >
          <CheckField label="Edge" hint="Roll two dice and keep the higher." />
          <CheckField label="Snag" hint="Roll two dice and keep the lower." />
          <NumberField label="Bonus" defaultValue="0" negative />
          <SelectField label="Who sees it">
            <option>Everyone in the campaign</option>
            <option>GM only</option>
            <option>Only you</option>
          </SelectField>
        </Dialog>
      </Screen>
    ),
    Offline: () => (
      <Screen at="Characters">
        <Head sync="pending" />
        <TwoViews names={["Play", "Manage"]} at="Play" />
        <Hero pending />
        <Notice title="You are offline" icon={WifiOff}>
          Rolls need a connection. Everything else is saved here and sent later.
        </Notice>
      </Screen>
    ),
    "Needs review": () => (
      <Screen at="Characters">
        <Head sync="review" />
        <TwoViews names={["Play", "Manage"]} at="Play" />
        <Hero />
        <Dialog
          title="Health was changed on another device"
          open
          onClose={nothing}
          actions={
            <>
              <Button>Drop my change</Button>
              <Button look="primary">Use it on 15: 12</Button>
            </>
          }
        >
          <p>You took 3 from Health when it was 12. In the meantime it became 15.</p>
        </Dialog>
      </Screen>
    ),
    Manage: () => (
      <Screen at="Characters">
        <Head />
        <TwoViews names={["Play", "Manage"]} at="Manage" />
        <Columns
          main={
            <>
              <Section title="Name and picture">
                <div className={styles.identity}>
                  <Portrait name="Rowan" size="l" />
                  <div>
                    <Button icon={Image}>Change picture</Button>
                    <Button icon={Pencil}>Rename</Button>
                  </div>
                </div>
              </Section>
              <Section title="Rules">
                <List label="Rules">
                  <Row
                    title="Rules and extensions"
                    detail="Ember Trail 1.2.0 · Winter Gear 1.0.0"
                    before={<ArrowUpCircle size={22} aria-hidden />}
                    open={link}
                    mark={<Badge>1.3.0 is out</Badge>}
                  />
                  <Row
                    title="Rules texts"
                    detail="4 tables: paths, gear, weather, omens"
                    before={<BookOpen size={22} aria-hidden />}
                    open={link}
                  />
                </List>
              </Section>
            </>
          }
          side={
            <>
              <Section title="History">
                <List label="History">
                  <Row
                    title="Activity"
                    detail="Every change and roll"
                    before={<History size={22} aria-hidden />}
                    open={link}
                  />
                  <Row
                    title="The Ninth Gate"
                    detail="The campaign Rowan is in"
                    before={<Swords size={22} aria-hidden />}
                    open={link}
                  />
                </List>
              </Section>
              <Section title="This character">
                <Button icon={Copy}>Duplicate</Button>
                <Button icon={Download}>Export</Button>
                <Button look="danger" icon={Archive}>
                  Archive
                </Button>
              </Section>
            </>
          }
        />
      </Screen>
    ),
  },
} satisfies Stories;
