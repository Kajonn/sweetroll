import { EllipsisVertical, History, Plus, Search } from "lucide-react";
import { Button, IconButton } from "../Button.tsx";
import { TextField } from "../Field.tsx";
import { PageHead } from "../Frame.tsx";
import { List, Row } from "../List.tsx";
import { Badge, Portrait, Section } from "../Surface.tsx";
import type { Stories } from "../stories/story.ts";
import { link, Screen } from "./parts.tsx";

const more = (name: string) => <IconButton icon={EllipsisVertical} label={`More for ${name}`} />;

export default {
  title: "Wireframe library",
  screen: true,
  stories: {
    Characters: () => (
      <Screen at="Characters">
        <PageHead
          title="Characters"
          actions={
            <>
              <IconButton icon={History} label="Activity of your characters" />
              <Button look="primary" icon={Plus}>
                New
              </Button>
            </>
          }
        />
        <TextField label="Find a character" type="search" placeholder="Name" />
        <Section title="In campaigns">
          <List label="In campaigns">
            <Row
              title="Rowan"
              detail="The Ninth Gate · today"
              before={<Portrait name="Rowan" />}
              open={link}
              after={more("Rowan")}
            />
          </List>
        </Section>
        <Section title="Not in a campaign">
          <List label="Not in a campaign">
            <Row
              title="Brother Osric"
              detail="Ember Trail · last week"
              before={<Portrait name="Brother Osric" />}
              open={link}
              after={more("Osric")}
            />
            <Row
              title="Test hero"
              detail="Ember Trail · in June"
              before={<Portrait name="Test hero" />}
              open={link}
              after={more("Test hero")}
            />
          </List>
        </Section>
        <Button look="quiet" icon={Search}>
          Show archived characters
        </Button>
      </Screen>
    ),
    Campaigns: () => (
      <Screen at="Campaigns">
        <PageHead
          title="Campaigns"
          actions={
            <Button look="primary" icon={Plus}>
              New
            </Button>
          }
        />
        <Section title="You run">
          <List label="You run">
            <Row
              title="The Ninth Gate"
              detail="Ember Trail · 4 players · today"
              open={link}
              mark={<Badge tone="warn">2 proposals</Badge>}
            />
          </List>
        </Section>
        <Section title="You play in">
          <List label="You play in">
            <Row title="Salt and Iron" detail="Run by Noor · you play Osric" open={link} />
          </List>
        </Section>
      </Screen>
    ),
  },
} satisfies Stories;
