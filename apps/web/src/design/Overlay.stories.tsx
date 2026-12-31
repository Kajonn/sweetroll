import { Archive, Download, EllipsisVertical, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "./Button.tsx";
import { NumberField } from "./Field.tsx";
import { Dialog, Menu } from "./Overlay.tsx";
import type { Stories } from "./stories/story.ts";

function Asks({ start }: { start: boolean }) {
  const [open, setOpen] = useState(start);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Change health</Button>
      <Dialog
        title="Ability check"
        open={open}
        onClose={() => setOpen(false)}
        actions={
          <>
            <Button look="quiet" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button look="primary" onClick={() => setOpen(false)}>
              Roll
            </Button>
          </>
        }
      >
        <NumberField label="Situational bonus" defaultValue="0" negative />
      </Dialog>
    </>
  );
}

export default {
  title: "Overlay",
  stories: {
    Closed: () => <Asks start={false} />,
    Open: () => <Asks start />,
    Menu: () => (
      <div>
        <Menu
          label="More for Rowan"
          icon={EllipsisVertical}
          items={[
            { label: "Export", icon: Download, onSelect: () => {} },
            { label: "Archive", icon: Archive, onSelect: () => {} },
            { label: "Delete for good", icon: Trash2, danger: true, onSelect: () => {} },
          ]}
        />
      </div>
    ),
  },
} satisfies Stories;
