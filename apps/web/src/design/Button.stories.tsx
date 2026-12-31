import { Download, EllipsisVertical, Plus, Trash2 } from "lucide-react";
import { Button, IconButton } from "./Button.tsx";
import type { Stories } from "./stories/story.ts";

export default {
  title: "Button",
  stories: {
    Looks: () => (
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Button look="primary" icon={Plus}>
          New character
        </Button>
        <Button icon={Download}>Export</Button>
        <Button look="quiet">Cancel</Button>
        <Button look="danger" icon={Trash2}>
          Delete for good
        </Button>
        <IconButton icon={EllipsisVertical} label="More" />
      </div>
    ),
    States: () => (
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Button look="primary" busy>
          Saving
        </Button>
        <Button disabled>Not now</Button>
        <Button look="primary" wide>
          A button as wide as its place, with a text that needs a second line on a phone
        </Button>
      </div>
    ),
  },
} satisfies Stories;
