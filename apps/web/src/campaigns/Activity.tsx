import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useCall } from "../api/client.ts";
import { Ago } from "../design/Ago.tsx";
import { Button } from "../design/Button.tsx";
import { List, Row } from "../design/List.tsx";
import { Empty } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { linkTo } from "../shell/links.tsx";
import { Part } from "../shell/pages.ts";
import { Problem } from "../shell/Problem.tsx";
import { Loading } from "../shell/Screen.tsx";
import { placeOf, sentence } from "./activity-words.ts";
import { Below } from "./Below.tsx";
import { useCampaign } from "./CampaignContext.ts";
import { campaignKey } from "./data.ts";
import { nameIn, personName } from "./people.ts";
import { ROLL_DIALOG, RollRow } from "./session/LatestRolls.tsx";
import { isRoll, type TableEvent, type TableRoll } from "./session/rolls.ts";

const t = texts("campaignActivity", {
  title: "Activity",
  none: "Nothing has happened yet",
  noneText: "Rolls, notes and changes of the rules are listed here.",
  earlier: "Show earlier",
});

const PAGE = 50;

/** Everything that happened at the table, as far as the person may see it and as far back as they ask for. */
function useActivity() {
  const call = useCall();
  const { campaignId, ready } = useCampaign();
  return useInfiniteQuery({
    queryKey: campaignKey(campaignId, "activity", "whole"),
    queryFn: ({ signal, pageParam: cursor }) => {
      const query = { limit: PAGE, ...(cursor !== "" && { cursor }) };
      return call("GET /campaigns/{campaignId}/activity", { params: { campaignId }, query }, { signal });
    },
    initialPageParam: "",
    getNextPageParam: ({ nextCursor }) => nextCursor,
    enabled: ready,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export default function Activity() {
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = useActivity();
  const [open, setOpen] = useState<TableRoll>();
  const events = data?.pages.flatMap((page) => page.events);
  return (
    <Below title={t("title")}>
      {error && <Problem error={error} onRetry={() => void refetch()} />}
      {events === undefined && !error && <Loading />}
      {events?.length === 0 && <Empty title={t("none")}>{t("noneText")}</Empty>}
      {events && events.length > 0 && (
        <List label={t("title")}>
          {events.map((event) => (
            <EventRow key={event.eventId} event={event} onOpen={setOpen} />
          ))}
        </List>
      )}
      {hasNextPage && (
        <p>
          <Button busy={isFetchingNextPage} onClick={() => void fetchNextPage()}>
            {t("earlier")}
          </Button>
        </p>
      )}
      <Part page={ROLL_DIALOG} event={open} onClose={() => setOpen(undefined)} />
    </Below>
  );
}

function EventRow({ event, onOpen }: { event: TableEvent; onOpen: (event: TableRoll) => void }) {
  const { gm, home, overview } = useCampaign();
  const { actorId, actorName, occurredAt } = event;
  const isHere = overview.people.some(({ userId }) => userId === actorId);
  const by = isHere ? nameIn(overview, actorId) : personName(actorName);
  if (isRoll(event)) return <RollRow event={event} by={by} onOpen={() => onOpen(event)} />;
  const place = placeOf(event, gm);
  return (
    <Row
      title={sentence(event)}
      detail={
        <>
          {by} · <Ago at={occurredAt} />
        </>
      }
      {...(place !== undefined && { open: linkTo(`${home}/${place}`) })}
    />
  );
}
