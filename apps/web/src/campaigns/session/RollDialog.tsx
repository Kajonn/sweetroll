import { Dialog } from "../../design/Overlay.tsx";
import { RollCard } from "../../rolls/RollCard.tsx";
import { type TableRoll, tableTitle } from "./rolls.ts";

/** A roll at the table with its dice, for whoever wants to know how it was counted. */
export default function RollDialog({
  event,
  onClose,
}: {
  event: TableRoll | undefined;
  onClose: () => void;
}) {
  const title = event ? tableTitle(event) : "";
  return (
    <Dialog title={title} open={event !== undefined} onClose={onClose}>
      {event && <RollCard roll={event.roll} title={title} />}
    </Dialog>
  );
}
