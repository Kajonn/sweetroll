import {
  Backpack,
  Drama,
  Images,
  LibraryBig,
  Lightbulb,
  type LucideIcon,
  Mail,
  NotebookText,
  ScrollText,
  Settings,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { Columns } from "../design/Frame.tsx";
import { List, Row } from "../design/List.tsx";
import { Badge, Section } from "../design/Surface.tsx";
import { formatTime, texts } from "../i18n/texts.ts";
import { linkTo } from "../shell/links.tsx";
import { useCampaign } from "./CampaignContext.ts";
import { isGm } from "./people.ts";
import { GmScreen } from "./session/GmHead.tsx";

const t = texts("prepare", {
  story: "The story",
  characters: "Characters",
  played: { one: "{count} player character", other: "{count} player characters" },
  others: { one: "{count} other", other: "{count} others" },
  notes: "Notes and handouts",
  noNotes: "None yet",
  notesText: "{all}, of which players see {shared}",
  scenes: "Scenes",
  noScenes: "Maps and pictures for the table",
  scenesText: { one: "{count} scene", other: "{count} scenes" },
  displays: { one: "{count} display", other: "{count} displays" },
  items: "Campaign items",
  noItems: "Items, spells and abilities of your own",
  itemsText: { one: "{count} made for this campaign", other: "{count} made for this campaign" },
  proposals: "Proposals",
  proposalsText: "From your players",
  waiting: "{count} waiting",
  activity: "Activity",
  activityText: "Every roll and change",
  group: "The group",
  members: "Members",
  you: "You",
  coGms: { one: "{count} co-GM", other: "{count} co-GMs" },
  players: { one: "{count} player", other: "{count} players" },
  invitations: "Invitations",
  noInvitations: "Invite someone with a link",
  open: { one: "{count} open, until {time}", other: "{count} open, the last until {time}" },
  rules: "Rules and extensions",
  settings: "Settings",
  settingsText: "Name, description, export, archive",
});

/** Everything of a campaign that a GM does between two sessions. */
export default function Prepare() {
  const { overview, home } = useCampaign();
  const { prepared, people, rules, items, proposals } = overview;
  if (prepared === null) return null;
  const { characters, played, notes, sharedNotes, scenes, displays, invitations, invitationsUntil } =
    prepared;
  const players = people.filter((person) => !isGm(person)).length;
  const coGms = people.length - players - 1;
  const until =
    invitationsUntil && formatTime(invitationsUntil, { weekday: "long", day: "numeric", month: "long" });
  const to = (view: string) => `${home}/${view}`;
  return (
    <GmScreen at="prepare">
      <Columns
        main={
          <Part title={t("story")}>
            <Way
              icon={Drama}
              to={to("characters")}
              title={t("characters")}
              detail={`${t("played", { count: played })}, ${t("others", { count: characters - played })}`}
            />
            <Way
              icon={NotebookText}
              to={to("notes")}
              title={t("notes")}
              detail={notes === 0 ? t("noNotes") : t("notesText", { all: notes, shared: sharedNotes })}
            />
            <Way
              icon={Images}
              to={to("scenes")}
              title={t("scenes")}
              detail={
                scenes + displays === 0
                  ? t("noScenes")
                  : `${t("scenesText", { count: scenes })}, ${t("displays", { count: displays })}`
              }
            />
            <Way
              icon={Backpack}
              to={to("items")}
              title={t("items")}
              detail={items === 0 ? t("noItems") : t("itemsText", { count: items })}
            />
            <Way
              icon={Lightbulb}
              to={to("proposals")}
              title={t("proposals")}
              detail={t("proposalsText")}
              mark={proposals > 0 && <Badge tone="warn">{t("waiting", { count: proposals })}</Badge>}
            />
            <Way icon={ScrollText} to={to("activity")} title={t("activity")} detail={t("activityText")} />
          </Part>
        }
        side={
          <Part title={t("group")}>
            <Way
              icon={Users}
              to={to("members")}
              title={t("members")}
              detail={[
                t("you"),
                ...(coGms > 0 ? [t("coGms", { count: coGms })] : []),
                t("players", { count: players }),
              ].join(", ")}
            />
            <Way
              icon={Mail}
              to={to("invitations")}
              title={t("invitations")}
              detail={until ? t("open", { count: invitations, time: until }) : t("noInvitations")}
            />
            <Way
              icon={LibraryBig}
              to={to("rules")}
              title={t("rules")}
              detail={`${rules.systemName} ${rules.semanticVersion}`}
            />
            <Way icon={Settings} to={to("settings")} title={t("settings")} detail={t("settingsText")} />
          </Part>
        }
      />
    </GmScreen>
  );
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <Section title={title}>
    <List label={title}>{children}</List>
  </Section>
);

/** Leads to one part of the campaign, and says how much is there. */
export const Way = ({
  icon: Icon,
  to,
  title,
  detail,
  mark,
}: {
  icon: LucideIcon;
  to: string;
  title: string;
  detail: string;
  mark?: ReactNode;
}) => (
  <Row title={title} detail={detail} before={<Icon size={22} aria-hidden />} open={linkTo(to)} mark={mark} />
);
