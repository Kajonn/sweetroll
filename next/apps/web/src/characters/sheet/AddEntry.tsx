import { Plus } from "lucide-react";
import { useState } from "react";
import { IconButton } from "../../design/Button.tsx";
import { texts } from "../../i18n/texts.ts";
import { Part } from "../../shell/pages.ts";
import type { SlotElement } from "../../sync/subject.ts";
import { PICKER } from "./dialogs.ts";
import { useSheet } from "./SheetContext.ts";

const t = texts("addEntry", { open: "Add to {slot}" });

export function AddEntry({ slot }: { slot: SlotElement }) {
  const { editable } = useSheet();
  const [open, setOpen] = useState(false);
  if (!editable) return null;
  return (
    <>
      <IconButton
        look="plain"
        icon={Plus}
        label={t("open", { slot: slot.label })}
        onClick={() => setOpen(true)}
      />
      <Part page={PICKER} slot={slot} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
