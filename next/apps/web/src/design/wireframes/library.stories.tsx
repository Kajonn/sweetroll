import { Plus } from "lucide-react";
import { Button } from "../Button.tsx";
import { PageHead } from "../Frame.tsx";
import { List, Row } from "../List.tsx";
import { Badge, Section } from "../Surface.tsx";
import type { Stories } from "../stories/story.ts";
import { link, Screen } from "./parts.tsx";

export default {
  title: "Wireframe library",
  screen: true,
  stories: {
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
