import { useState } from "react";
import { Ago } from "../../design/Ago.tsx";
import { List, Row } from "../../design/List.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { Section } from "../../design/Surface.tsx";
import { formatNumber, texts } from "../../i18n/texts.ts";
import { RollCard } from "../../rolls/RollCard.tsx";
import { outcomeText } from "../../rolls/describe.ts";
import { type ActivityEvent, useLatestActivity } from "../activity.ts";
import { namesOf, rollTitle } from "../names.ts";
import { useSheet } from "./SheetContext.ts";

const t = texts("latestRolls", { title: "Latest rolls" });

const SHOWN = 6;

export function LatestRolls() {
  const { play } = useSheet();
  const { data } = useLatestActivity(play.character);
  const [open, setOpen] = useState<ActivityEvent>();
  const rolls = (data ?? []).filter(({ roll }) => roll !== undefined).slice(0, SHOWN);
  if (rolls.length === 0) return null;
  return (
    <Section title={t("title")}>
      <List label={t("title")}>
        {rolls.map((event) => (
          <Row
            key={event.eventId}
            title={rollTitle(play.view, event)}
            detail={<RollLine event={event} />}
            open={(content, className) => (
              <button type="button" className={className} onClick={() => setOpen(event)}>
                {content}
              </button>
            )}
          />
        ))}
      </List>
      <RollDialog event={open} onClose={() => setOpen(undefined)} />
    </Section>
  );
}

export function RollDialog({ event, onClose }: { event: ActivityEvent | undefined; onClose: () => void }) {
  const { view } = useSheet().play;
  const title = event ? rollTitle(view, event) : "";
  return (
    <Dialog title={title} open={event !== undefined} onClose={onClose}>
      {event?.roll && <RollCard roll={event.roll} title={title} names={namesOf(view)} />}
    </Dialog>
  );
}

function RollLine({ event: { roll, occurredAt } }: { event: ActivityEvent }) {
  if (roll === undefined) return null;
  const { cards } = roll.breakdown;
  const said = cards ? cards.drawn.map(({ label }) => label) : [formatNumber(roll.total), outcomeText(roll)];
  return (
    <>
      {said.filter((text) => text !== "").join(" · ")} · <Ago at={occurredAt} />
    </>
  );
}
