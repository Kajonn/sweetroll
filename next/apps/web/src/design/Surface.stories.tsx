import { CloudOff, EyeOff, Plus, TriangleAlert, Users } from "lucide-react";
import { Button } from "./Button.tsx";
import { Badge, Empty, Notice, Placeholder, Portrait, Section } from "./Surface.tsx";
import type { Stories } from "./stories/story.ts";

export default {
  title: "Surface",
  stories: {
    Section: () => (
      <Section title="Equipment" aside={<Button icon={Plus}>Add</Button>}>
        <p>What Rowan carries.</p>
      </Section>
    ),
    Notices: () => (
      <>
        <Notice title="Saved for later" icon={CloudOff}>
          You are offline. Changes are sent when the connection is back.
        </Notice>
        <Notice
          tone="warn"
          title="Health changed somewhere else"
          icon={TriangleAlert}
          action={<Button>Review</Button>}
        >
          Your change was not saved.
        </Notice>
        <Notice tone="danger" title="This character is unavailable" />
        <Notice tone="ok" title="Published version 1.3.0" />
      </>
    ),
    Badges: () => (
      <p style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Badge icon={EyeOff} tone="warn">
          GM only
        </Badge>
        <Badge icon={Users}>All players</Badge>
        <Badge tone="ok">Published</Badge>
        <Badge tone="danger">Archived</Badge>
      </p>
    ),
    Empty: () => (
      <Empty title="No characters yet" action={<Button look="primary">New character</Button>}>
        Make one yourself, or open the invitation that your GM sent.
      </Empty>
    ),
    Placeholder: () => <Placeholder label="Loading characters" />,
    Portraits: () => (
      <p style={{ display: "flex", gap: 8 }}>
        <Portrait name="Rowan" size="s" />
        <Portrait name="Ash of the Vale" />
        <Portrait name="Ember Road" size="l" />
      </p>
    ),
  },
} satisfies Stories;
