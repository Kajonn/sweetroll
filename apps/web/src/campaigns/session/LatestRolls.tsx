import { useState } from "react";
import { Ago } from "../../design/Ago.tsx";
import { List, Row } from "../../design/List.tsx";
import { Badge, Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { audienceName } from "../../rolls/audience.ts";
import { cameTo } from "../../rolls/outcome.ts";
import { Part, page } from "../../shell/pages.ts";
import { isRoll, type TableEvent, type TableRoll, tableTitle } from "./rolls.ts";

const t = texts("tableLatest", { title: "Latest rolls" });

const SHOWN = 6;
/** Loads after the list, and opens on a tap. */
export const ROLL_DIALOG = page(() => import("./RollDialog.tsx"));

/** The last rolls at the table, each with its dice behind it. */
export function LatestRolls({ events }: { events: readonly TableEvent[] }) {
  const [open, setOpen] = useState<TableRoll>();
  const rolls = events.filter(isRoll).slice(0, SHOWN);
  if (rolls.length === 0) return null;
  return (
    <Section title={t("title")}>
      <List label={t("title")}>
        {rolls.map((event) => (
          <RollRow key={event.eventId} event={event} onOpen={() => setOpen(event)} />
        ))}
      </List>
      <Part page={ROLL_DIALOG} event={open} onClose={() => setOpen(undefined)} />
    </Section>
  );
}

export function RollRow({
  event,
  by,
  onOpen,
}: {
  event: TableRoll;
  /** Who rolled, where that is to be said. */
  by?: string;
  onOpen: () => void;
}) {
  const { roll, occurredAt } = event;
  return (
    <Row
      title={tableTitle(event)}
      detail={
        <>
          {[...cameTo(roll), ...(by === undefined ? [] : [by])].join(" · ")} · <Ago at={occurredAt} />
        </>
      }
      mark={roll.audience !== "campaign" && <Badge tone="warn">{audienceName(roll.audience)}</Badge>}
      open={(content, className) => (
        <button type="button" className={className} onClick={onOpen}>
          {content}
        </button>
      )}
    />
  );
}
