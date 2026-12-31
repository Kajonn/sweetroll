import type { CampaignOverview } from "@sweetroll/contracts";
import { Backpack, Drama, Lightbulb, Plus, ScrollText, UserRoundPlus, Users } from "lucide-react";
import { useCall } from "../api/client.ts";
import { Button } from "../design/Button.tsx";
import { Columns } from "../design/Frame.tsx";
import { List, Row } from "../design/List.tsx";
import { Empty, Notice, Portrait, Section } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { useThumbnail } from "../pictures/pictures.ts";
import { LinkButton, linkTo } from "../shell/links.tsx";
import { Part, page } from "../shell/pages.ts";
import { Problem } from "../shell/Problem.tsx";
import { Loading, Screen } from "../shell/Screen.tsx";
import { useCampaignChange } from "./change.ts";
import { useCampaign, useCampaignRead } from "./CampaignContext.ts";
import { CampaignNotices } from "./CampaignNotices.tsx";
import { nameIn } from "./people.ts";
import { RecentNotes } from "./notes/RecentNotes.tsx";
import { LatestRolls } from "./session/LatestRolls.tsx";
import { type TableEvent, useLatest } from "./session/rolls.ts";
import { factsOf, resourceText } from "./session/summary.ts";
import { Way } from "./Way.tsx";

const t = texts("playerCampaign", {
  runBy: "Run by {name}",
  playing: "you play {names}",
  yours: "Your characters",
  new: "New",
  bringIn: "Bring in",
  none: "You have no character here yet",
  noneText: "Make one, or bring in one that you have.",
  offered: "A GM made a character for you: {name}",
  takeOver: "Take over",
  group: "The group",
  members: "Members",
  others: { one: "and {count} other", other: "and {count} others" },
  items: "Campaign items",
  itemsText: { one: "{count} item, or propose one", other: "{count} items, or propose one" },
  noItems: "Propose the first one",
  proposals: "Your proposals",
  waiting: { one: "{count} waits for your GM", other: "{count} wait for your GM" },
  activity: "Activity",
  activityText: "Every roll and change that you may see",
});

const LIVE_MESSAGES = page(() => import("./session/LiveMessages.tsx"));
const NOTHING: readonly TableEvent[] = [];

/** A campaign for someone who plays in it. */
export default function Player() {
  const { overview, home, open } = useCampaign();
  const { campaign, people, items, proposals, offered } = overview;
  const events = useLatest().data?.events ?? NOTHING;
  const { data: characters, error, refetch } = useYours();
  const names = characters?.map(({ character }) => character.name).join(", ") ?? "";
  const gm = people.find(({ role }) => role === "owner");
  const others = people.filter(({ userId }) => userId !== overview.you.userId);
  return (
    <Screen
      title={campaign.title}
      detail={[
        t("runBy", { name: gm ? nameIn(overview, gm.userId) : "" }),
        ...(names === "" ? [] : [t("playing", { names })]),
      ].join(" · ")}
    >
      <CampaignNotices />
      {campaign.description.trim() !== "" && <p>{campaign.description}</p>}
      <Columns
        main={
          <>
            <Section
              title={t("yours")}
              aside={
                open && (
                  <LinkButton to={`${home}/characters/new`} icon={Plus}>
                    {t("new")}
                  </LinkButton>
                )
              }
            >
              {error && !characters && <Problem error={error} onRetry={() => void refetch()} />}
              {!characters && !error && <Loading />}
              {characters?.length === 0 && (
                <Empty
                  title={t("none")}
                  action={
                    open && (
                      <LinkButton to={`${home}/characters/bring-in`} icon={UserRoundPlus}>
                        {t("bringIn")}
                      </LinkButton>
                    )
                  }
                >
                  {t("noneText")}
                </Empty>
              )}
              {characters && characters.length > 0 && (
                <List label={t("yours")}>
                  {characters.map((one) => (
                    <YourCharacter key={one.character.characterId} of={one} />
                  ))}
                </List>
              )}
            </Section>
            {offered.map((character) => (
              <Offered key={character.characterId} character={character} />
            ))}
            <RecentNotes />
          </>
        }
        side={
          <>
            <LatestRolls events={events} />
            <Section title={t("group")}>
              <List label={t("group")}>
                <Way
                  icon={Users}
                  to={`${home}/members`}
                  title={t("members")}
                  detail={shortened(others.map(({ userId }) => nameIn(overview, userId)))}
                />
                <Way
                  icon={Backpack}
                  to={`${home}/items`}
                  title={t("items")}
                  detail={items === 0 ? t("noItems") : t("itemsText", { count: items })}
                />
                {proposals > 0 && (
                  <Way
                    icon={Lightbulb}
                    to={`${home}/proposals`}
                    title={t("proposals")}
                    detail={t("waiting", { count: proposals })}
                  />
                )}
                <Way
                  icon={ScrollText}
                  to={`${home}/activity`}
                  title={t("activity")}
                  detail={t("activityText")}
                />
              </List>
            </Section>
          </>
        }
      />
      <Part page={LIVE_MESSAGES} events={events} />
    </Screen>
  );
}

const NAMES = 3;
const shortened = (names: readonly string[]): string => {
  const first = names.slice(0, names.length === NAMES + 1 ? NAMES + 1 : NAMES).join(", ");
  const others = names.length - NAMES;
  return others > 1 ? `${first} ${t("others", { count: others })}` : first;
};

/** The characters that the person plays here, as their sheets show them. */
function useYours() {
  const call = useCall();
  const { campaignId } = useCampaign();
  return useCampaignRead(["characters", "session"], async (signal) => {
    const input = { params: { campaignId }, query: { limit: 100 } };
    return (await call("GET /campaigns/{campaignId}/session", input, { signal })).characters;
  });
}

type Yours = NonNullable<ReturnType<typeof useYours>["data"]>[number];

function YourCharacter({ of: { character, view, portrait } }: { of: Yours }) {
  const { characterId, name } = character;
  const src = useThumbnail(characterId, { fileId: portrait.portrait?.fileId });
  return (
    <Row
      title={name}
      detail={[resourceText(view), ...factsOf(view)].filter(Boolean).join(" · ")}
      before={<Portrait name={name} src={src} />}
      open={linkTo(`/characters/${characterId}`)}
    />
  );
}

/** A character that a GM made for this person. */
function Offered({ character }: { character: CampaignOverview["offered"][number] }) {
  const { connected, open } = useCampaign();
  const { characterId, name, revision } = character;
  const claim = useCampaignChange("POST /campaigns/{campaignId}/characters/{characterId}/claim", {
    touches: ["characters"],
    // The GM may have changed something on it since.
    renew: async (change, { offered }) => ({
      ...change,
      body: {
        expectedCharacterRevision:
          offered.find((other) => other.characterId === characterId)?.revision ?? revision,
      },
    }),
  });
  return (
    <>
      {claim.error && <Problem error={claim.error} />}
      <Notice
        icon={Drama}
        title={t("offered", { name })}
        action={
          open && (
            <Button
              look="primary"
              disabled={!connected}
              busy={claim.isPending}
              onClick={() =>
                claim.mutate({ params: { characterId }, body: { expectedCharacterRevision: revision } })
              }
            >
              {t("takeOver")}
            </Button>
          )
        }
      />
    </>
  );
}
