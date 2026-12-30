import { EllipsisVertical, Eye } from "lucide-react";
import { IconButton } from "./Button.tsx";
import { List, Row, Stat, Stats } from "./List.tsx";
import { Badge, Portrait } from "./Surface.tsx";
import type { Stories } from "./stories/story.ts";

const link = (content: React.ReactNode, className: string) => (
  <a href="#open" className={className}>
    {content}
  </a>
);

export default {
  title: "List",
  stories: {
    Rows: () => (
      <List label="Characters">
        <Row title="Rowan" detail="Warden · Ember Trail" before={<Portrait name="Rowan" />} open={link} />
        <Row
          title="Ash of the Long Winter, Keeper of the Ninth Gate"
          detail="Changed yesterday"
          before={<Portrait name="Ash Winter" />}
          open={link}
          after={<IconButton icon={EllipsisVertical} label="More for Ash" />}
        />
        <Row title="Torch" detail="6 left" after={<Badge icon={Eye}>All players</Badge>} />
      </List>
    ),
    Stats: () => (
      <Stats label="Abilities">
        <Stat label="Strength" value={14} onEdit={() => {}} editLabel="Change" />
        <Stat label="Dexterity" value={-1} onEdit={() => {}} editLabel="Change" />
        <Stat label="Constitution" value={9} />
        <Stat label="Defense" value={13} />
        <Stat label="Ancestry" value="Forest dweller" onEdit={() => {}} editLabel="Change" />
      </Stats>
    ),
  },
} satisfies Stories;
