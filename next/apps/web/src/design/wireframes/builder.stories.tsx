import {
  Backpack,
  Dices,
  EllipsisVertical,
  GripVertical,
  Info,
  LayoutList,
  ListPlus,
  Plus,
  Smartphone,
  TriangleAlert,
  Wrench,
} from "lucide-react";
import { Button, IconButton } from "../Button.tsx";
import { CheckField, NumberField, SelectField, TextField } from "../Field.tsx";
import { PageHead, Stack } from "../Frame.tsx";
import { List, Row, Stat, Stats } from "../List.tsx";
import { Resource } from "../Resource.tsx";
import { RollButton } from "../Roll.tsx";
import { Badge, Section } from "../Surface.tsx";
import { SyncStatus } from "../SyncStatus.tsx";
import type { Stories } from "../stories/story.ts";
import { link, nothing, Screen, TwoViews } from "./parts.tsx";
import styles from "./wireframes.module.css";

const AREAS = [
  ["Basics", Info],
  ["Attributes", ListPlus],
  ["Dice", Dices],
  ["Items", Backpack],
  ["Sheet", LayoutList],
  ["Advanced", Wrench],
] as const;

const Head = () => (
  <PageHead
    title="Ember Trail"
    detail={
      <>
        <span>Draft after 1.2.0</span>
        <SyncStatus state="saved" />
      </>
    }
    actions={
      <>
        <Button icon={TriangleAlert}>1 problem</Button>
        <Button look="primary">Publish</Button>
        <IconButton icon={EllipsisVertical} label="More for Ember Trail" />
      </>
    }
  />
);

const Attributes = () => (
  <Section title="Hero" aside={<Button icon={Plus}>Attribute</Button>}>
    <List label="Attributes of a hero">
      <Row
        title="Might"
        detail="Whole number, 0 to 6"
        before={<GripVertical size={18} aria-hidden />}
        open={link}
      />
      <Row
        title="Guard"
        detail="Calculated: 10 + Grace + Level"
        before={<GripVertical size={18} aria-hidden />}
        open={link}
      />
      <Row
        title="Health"
        detail="Resource, 0 to 10 + Might × 4"
        before={<GripVertical size={18} aria-hidden />}
        open={link}
      />
      <Row
        title="Luck"
        detail="Whole number"
        before={<GripVertical size={18} aria-hidden />}
        open={link}
        mark={<Badge tone="warn">Not on the sheet</Badge>}
      />
    </List>
  </Section>
);

const Editor = () => (
  <Section title="Might" aside={<IconButton icon={EllipsisVertical} label="More for Might" />}>
    <TextField label="Name" defaultValue="Might" />
    <SelectField label="Kind">
      <option>Whole number</option>
      <option>Decimal number</option>
      <option>Text</option>
      <option>One of several</option>
      <option>Yes or no</option>
      <option>Resource</option>
      <option>Calculated</option>
    </SelectField>
    <div className={styles.pair}>
      <NumberField label="Lowest" defaultValue="0" />
      <NumberField label="Highest" defaultValue="6" />
      <NumberField label="Starts at" defaultValue="1" />
    </div>
    <CheckField label="Players can change it" defaultChecked />
  </Section>
);

const Preview = () => (
  <>
    <Stats label="Attributes">
      <Stat label="Might" value={1} />
      <Stat label="Grace" value={1} />
      <Stat label="Guard" value={12} />
    </Stats>
    <Resource name="Health" current={14} min={0} max={14} step={1} onAdjust={nothing} onSet={nothing} />
    <RollButton name="Test Might" onRoll={nothing} />
  </>
);

export default {
  title: "Wireframe builder",
  screen: true,
  stories: {
    Attributes: () => (
      <Screen at="Systems">
        <Head />
        <div className={styles.narrow}>
          <TwoViews names={AREAS.map(([name]) => name)} at="Attributes" />
        </div>
        <div className={styles.builder}>
          <nav className={styles.areas} aria-label="Parts of the system">
            {AREAS.map(([name, Icon]) => (
              <a key={name} href="#area" aria-current={name === "Attributes" ? "page" : undefined}>
                <Icon size={20} aria-hidden />
                {name}
              </a>
            ))}
          </nav>
          <Stack>
            <Attributes />
            <div className={styles.wide}>
              <Editor />
            </div>
            <div className={styles.narrow}>
              <Button icon={Smartphone} wide>
                Preview the sheet
              </Button>
            </div>
          </Stack>
          <section className={styles.preview} aria-label="Preview">
            <Preview />
          </section>
        </div>
      </Screen>
    ),
    "Dice on a sheet": () => (
      <Screen at="Systems">
        <Head />
        <div className={styles.narrow}>
          <TwoViews names={AREAS.map(([name]) => name)} at="Dice" />
        </div>
        <div className={styles.builder}>
          <nav className={styles.areas} aria-label="Parts of the system">
            {AREAS.map(([name, Icon]) => (
              <a key={name} href="#area" aria-current={name === "Dice" ? "page" : undefined}>
                <Icon size={20} aria-hidden />
                {name}
              </a>
            ))}
          </nav>
          <Section
            title="Test Might"
            aside={<IconButton icon={EllipsisVertical} label="More for Test Might" />}
          >
            <TextField label="Name" defaultValue="Test Might" />
            <SelectField label="Dice">
              <option>1d20</option>
              <option>2d6</option>
              <option>A pool of dice</option>
            </SelectField>
            <SelectField label="Add an attribute">
              <option>Might</option>
              <option>Grace</option>
            </SelectField>
            <p>
              The roll: <span className={styles.code}>1d20 + Might</span>
            </p>
            <List label="Outcomes">
              <Row title="Success" detail="15 or more" open={link} />
              <Row title="Failure" detail="Everything else" open={link} />
            </List>
            <div className={styles.pair}>
              <Button icon={Plus}>Outcome</Button>
              <Button>Choices before the roll</Button>
              <Button>Write the formula</Button>
            </div>
          </Section>
          <section className={styles.preview} aria-label="Preview">
            <Preview />
          </section>
        </div>
      </Screen>
    ),
  },
} satisfies Stories;
