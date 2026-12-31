import type { CampaignPage } from "@sweetroll/contracts";
import { useQuery } from "@tanstack/react-query";
import { Archive, ArrowLeft, Mail, Plus } from "lucide-react";
import { useSearchParams } from "wouter";
import { useCall } from "../api/client.ts";
import { allPages } from "../api/pages.ts";
import { List, Row } from "../design/List.tsx";
import { Empty, Section } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { LinkButton, linkTo } from "../shell/links.tsx";
import { Problem } from "../shell/Problem.tsx";
import { Loading, Screen } from "../shell/Screen.tsx";
import { CAMPAIGNS } from "./data.ts";
import { personName } from "./people.ts";

const t = texts("campaigns", {
  title: "Campaigns",
  archivedTitle: "Archived campaigns",
  new: "New",
  join: "Use an invitation",
  run: "You run",
  playIn: "You play in",
  runBy: "Run by {name}",
  playing: "You play {names}",
  none: "You are in no campaign yet",
  noneText: "Start one for your group, or open the invitation that your GM sends you.",
  noneArchived: "Nothing is archived",
  showArchived: "Show archived campaigns",
  showActive: "Back to your campaigns",
});

const ARCHIVED = "/campaigns?show=archived";

type Listed = CampaignPage["campaigns"][number];

export default function Library() {
  const [search] = useSearchParams();
  const archived = search.get("show") === "archived";
  const call = useCall();
  const { data, error, refetch } = useQuery({
    queryKey: CAMPAIGNS,
    queryFn: ({ signal }) =>
      allPages(async (cursor) => {
        const query = { limit: 100, ...(cursor !== undefined && { cursor }) };
        const page = await call("GET /campaigns", { query }, { signal });
        return { items: page.campaigns, nextCursor: page.nextCursor };
      }),
    staleTime: 0,
  });
  const shown = data?.filter(({ status }) => (status === "archived") === archived);
  const groups = [
    { title: t("run"), campaigns: shown?.filter(({ role }) => role !== "player") ?? [] },
    { title: t("playIn"), campaigns: shown?.filter(({ role }) => role === "player") ?? [] },
  ].filter(({ campaigns }) => campaigns.length > 0);
  return (
    <Screen
      title={t(archived ? "archivedTitle" : "title")}
      actions={
        !archived && (
          <LinkButton to="/campaigns/new" look="primary" icon={Plus}>
            {t("new")}
          </LinkButton>
        )
      }
    >
      {error && <Problem error={error} onRetry={() => void refetch()} />}
      {data === undefined && !error && <Loading />}
      {shown?.length === 0 &&
        (archived ? <Empty title={t("noneArchived")} /> : <Empty title={t("none")}>{t("noneText")}</Empty>)}
      {groups.map(({ title, campaigns }) => (
        <Section key={title} title={title}>
          <List label={title}>
            {campaigns.map((campaign) => (
              <Row
                key={campaign.campaignId}
                title={campaign.title}
                detail={detailOf(campaign)}
                open={linkTo(`/campaigns/${campaign.campaignId}`)}
              />
            ))}
          </List>
        </Section>
      ))}
      {!archived && (
        <LinkButton to="/campaigns/join" icon={Mail}>
          {t("join")}
        </LinkButton>
      )}
      <LinkButton to={archived ? "/campaigns" : ARCHIVED} look="quiet" icon={archived ? ArrowLeft : Archive}>
        {t(archived ? "showActive" : "showArchived")}
      </LinkButton>
    </Screen>
  );
}

function detailOf({ role, ownerName, systemName, characters }: Listed): string {
  const names = characters.join(", ");
  return [
    ...(role === "owner" ? [] : [t("runBy", { name: personName(ownerName) })]),
    ...(names === "" ? [] : [t("playing", { names })]),
    systemName,
  ].join(" · ");
}
