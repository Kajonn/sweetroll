import type { ReactNode } from "react";
import { Ago } from "../design/Ago.tsx";
import { Button } from "../design/Button.tsx";
import { List, Row } from "../design/List.tsx";
import { texts } from "../i18n/texts.ts";
import type { ActivityEvent } from "./activity.ts";
import { sentence } from "./activity-words.ts";
import type { View } from "./titles.ts";

const t = texts("activityList", { earlier: "Show earlier" });

type Open = (content: ReactNode, className: string) => ReactNode;

/** What happened, the newest first. */
export function ActivityList<Event extends ActivityEvent>({
  label,
  events,
  view,
  about,
  open,
  earlier,
}: {
  label: string;
  events: readonly Event[];
  view?: View | undefined;
  /** What stands before the time. */
  about?: (event: Event) => string;
  /** Where a row leads, when it leads anywhere. */
  open: (event: Event) => Open | undefined;
  earlier: { more: boolean; busy: boolean; read: () => void };
}) {
  return (
    <>
      <List label={label}>
        {events.map((event) => {
          const leads = open(event);
          return (
            <Row
              key={event.eventId}
              title={sentence(event, view)}
              detail={
                <>
                  {about && `${about(event)} · `}
                  <Ago at={event.occurredAt} />
                </>
              }
              {...(leads && { open: leads })}
            />
          );
        })}
      </List>
      {earlier.more && (
        <p>
          <Button busy={earlier.busy} onClick={earlier.read}>
            {t("earlier")}
          </Button>
        </p>
      )}
    </>
  );
}
