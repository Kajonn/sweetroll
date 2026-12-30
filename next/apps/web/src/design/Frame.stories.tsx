import { CircleUser, Drama, EllipsisVertical, LibraryBig, Swords } from "lucide-react";
import { IconButton } from "./Button.tsx";
import { Columns, Frame, PageHead } from "./Frame.tsx";
import { Portrait, Section } from "./Surface.tsx";
import { SyncStatus } from "./SyncStatus.tsx";
import type { Stories } from "./stories/story.ts";
import { Views } from "./Views.tsx";

const link = (content: React.ReactNode, current: boolean) => (
  <a href="#place" aria-current={current ? "page" : undefined}>
    {content}
  </a>
);
const places = [
  { name: "Characters", icon: Drama, current: true, link },
  { name: "Campaigns", icon: Swords, current: false, link },
  { name: "Systems", icon: LibraryBig, current: false, link },
  { name: "Account", icon: CircleUser, current: false, link },
];

export default {
  title: "Frame",
  screen: true,
  stories: {
    Screen: () => (
      <Frame brand={<strong>Sweetroll</strong>} places={places}>
        <PageHead
          title="Rowan of the Silver Marches"
          before={<Portrait name="Rowan" />}
          detail={
            <>
              <span>Warden · Ember Trail</span>
              <SyncStatus state="saved" />
            </>
          }
          actions={<IconButton icon={EllipsisVertical} label="More" />}
        />
        <Views
          label="Views"
          items={[
            { name: "Play", current: true, link },
            { name: "Manage", current: false, link },
          ]}
        />
        <Columns
          main={<Section title="Abilities">The larger part</Section>}
          side={<Section title="Rolls">The smaller part</Section>}
        />
      </Frame>
    ),
  },
} satisfies Stories;
