import type { ReactNode } from "react";
import { Views } from "../../design/Views.tsx";
import { texts } from "../../i18n/texts.ts";
import { linkTo } from "../../shell/links.tsx";
import { Screen } from "../../shell/Screen.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { CampaignNotices } from "../CampaignNotices.tsx";
import { isGm, nameIn } from "../people.ts";

const t = texts("gmHead", {
  run: "You run this campaign",
  runWith: "You run this campaign with {names}",
  players: { one: "{count} player", other: "{count} players" },
  noPlayers: "no players yet",
  views: "Views",
  session: "Session",
  prepare: "Prepare",
});

/** The top of a campaign for whoever runs it, with its two halves. */
export function GmScreen({ at, children }: { at: "session" | "prepare"; children: ReactNode }) {
  const { home, overview } = useCampaign();
  const { people, you, campaign } = overview;
  const others = people.filter((person) => isGm(person) && person.userId !== you.userId);
  const names = others.map(({ userId }) => nameIn(overview, userId)).join(", ");
  const count = people.filter((person) => !isGm(person)).length;
  return (
    <Screen
      title={campaign.title}
      detail={[
        names === "" ? t("run") : t("runWith", { names }),
        count === 0 ? t("noPlayers") : t("players", { count }),
      ].join(" · ")}
    >
      <Views
        label={t("views")}
        items={[
          { name: t("session"), current: at === "session", link: linkTo(home) },
          { name: t("prepare"), current: at === "prepare", link: linkTo(`${home}/prepare`) },
        ]}
      />
      <CampaignNotices />
      {children}
    </Screen>
  );
}
