import { Empty, Section } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { linkTo } from "../shell/links.tsx";
import { Problem } from "../shell/Problem.tsx";
import { Loading, Screen } from "../shell/Screen.tsx";
import { ActivityList } from "./ActivityList.tsx";
import { usePlayedActivity } from "./whole-activity.ts";

const t = texts("playedActivity", {
  title: "Activity of your characters",
  section: "Changes and rolls",
  none: "Nothing has happened yet",
  noneText: "What you change and roll with your characters is listed here.",
  back: "Back to your characters",
});

/** The history of every character that someone plays, as one list. */
export default function Activity() {
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = usePlayedActivity();
  const events = data?.pages.flatMap((page) => page.events);
  return (
    <Screen title={t("title")}>
      {error && <Problem error={error} onRetry={() => void refetch()} />}
      {events === undefined && !error && <Loading />}
      {events?.length === 0 && <Empty title={t("none")}>{t("noneText")}</Empty>}
      {events !== undefined && events.length > 0 && (
        <Section title={t("section")}>
          <ActivityList
            label={t("section")}
            events={events}
            about={({ character }) => character.name}
            open={({ character }) => linkTo(`/characters/${character.characterId}/activity`)}
            earlier={{ more: hasNextPage, busy: isFetchingNextPage, read: () => void fetchNextPage() }}
          />
        </Section>
      )}
      <p>{linkTo("/characters")(t("back"))}</p>
    </Screen>
  );
}
