import { useState } from "react";
import { Empty, Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { ActivityList } from "../ActivityList.tsx";
import { type ActivityEvent, useLatestActivity } from "../activity.ts";
import { RollDialog } from "../sheet/LatestRolls.tsx";
import { useSheet } from "../sheet/SheetContext.ts";
import { useWholeActivity } from "../whole-activity.ts";

const t = texts("history", { title: "Activity", none: "Nothing has happened yet" });

/** Everything that happened to the character. Without a network the last part of it, as it was kept. */
export function History() {
  const { play, connected } = useSheet();
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = useWholeActivity(
    play.character,
  );
  const latest = useLatestActivity(play.character);
  const [open, setOpen] = useState<ActivityEvent>();
  const events = data?.pages.flatMap((page) => page.events) ?? latest.data;
  return (
    <Section title={t("title")}>
      {error && connected && <Problem error={error} onRetry={() => void refetch()} />}
      {events === undefined && !error && <Loading />}
      {events?.length === 0 && <Empty title={t("none")} />}
      {events !== undefined && events.length > 0 && (
        <ActivityList
          label={t("title")}
          events={events}
          view={play.view}
          open={(event) =>
            event.roll &&
            ((content, className) => (
              <button type="button" className={className} onClick={() => setOpen(event)}>
                {content}
              </button>
            ))
          }
          earlier={{ more: hasNextPage, busy: isFetchingNextPage, read: () => void fetchNextPage() }}
        />
      )}
      <RollDialog event={open} onClose={() => setOpen(undefined)} />
    </Section>
  );
}
