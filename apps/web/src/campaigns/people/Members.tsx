import { DoorOpen, EllipsisVertical, UserMinus, UserPlus, UserRoundCog } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useLocation } from "wouter";
import { Button } from "../../design/Button.tsx";
import { List, Row } from "../../design/List.tsx";
import { Dialog, Menu, type MenuItem } from "../../design/Overlay.tsx";
import { Portrait } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { LinkButton } from "../../shell/links.tsx";
import { Problem } from "../../shell/Problem.tsx";
import { Below } from "../Below.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { useCampaignChange } from "../change.ts";
import { CAMPAIGNS } from "../data.ts";
import { isGm, namesOfAll, type Person, personName, roleName } from "../people.ts";

const t = texts("members", {
  title: "Members",
  invite: "Invite someone",
  you: "{name} (you)",
  more: "More for {name}",
  makeCoGm: "Make co-GM",
  makePlayer: "Make player",
  remove: "Remove",
  removeSure: "Remove {name} from the campaign?",
  removeText: "They see nothing of the campaign any more.",
  goHome: "Characters that they brought in go home with them. Characters that were made here stay.",
  leave: "Leave the campaign",
  leaveSure: "Leave {title}?",
  leaveText: "You see nothing of it any more, until someone invites you again.",
  goHomeWithYou: "Characters that you brought in go home with you. Characters that were made here stay.",
  keep: "Cancel",
  leaveNow: "Leave",
});

const WHAT = { player: "co_gm", co_gm: "player" } as const;

/** Everyone in the campaign, what they are in it, and the way out. */
export default function Members() {
  const { overview, gm, open, connected, home } = useCampaign();
  const { people, you } = overview;
  const [asked, setAsked] = useState<Person>();
  const names = namesOfAll(people);
  const change = useCampaignChange("PATCH /campaigns/{campaignId}/members/{userId}");
  const itemsFor = (person: Person): MenuItem[] => {
    const { userId, role } = person;
    // The owner decides who runs the campaign with them.
    const mayRemove = you.role === "owner" || role === "player";
    if (!gm || !open || !connected || userId === you.userId || role === "owner" || !mayRemove) return [];
    return [
      ...(you.role === "owner"
        ? [
            {
              label: t(role === "player" ? "makeCoGm" : "makePlayer"),
              icon: UserRoundCog,
              onSelect: () => change.mutate({ params: { userId }, body: { role: WHAT[role] } }),
            },
          ]
        : []),
      { label: t("remove"), icon: UserMinus, danger: true, onSelect: () => setAsked(person) },
    ];
  };
  const me = people.find(({ userId }) => userId === you.userId);
  return (
    <Below
      title={t("title")}
      actions={
        gm &&
        open && (
          <LinkButton to={`${home}/invitations`} icon={UserPlus}>
            {t("invite")}
          </LinkButton>
        )
      }
    >
      {change.error && <Problem error={change.error} />}
      <List label={t("title")}>
        {people.map((person) => {
          const name = names.get(person.userId) ?? "";
          const items = itemsFor(person);
          return (
            <Row
              key={person.userId}
              title={person.userId === you.userId ? t("you", { name }) : name}
              detail={roleName(person.role)}
              before={<Portrait name={personName(person.name)} />}
              after={
                items.length > 0 && <Menu label={t("more", { name })} icon={EllipsisVertical} items={items} />
              }
            />
          );
        })}
      </List>
      {you.role !== "owner" && (
        <Button look="danger" icon={DoorOpen} disabled={!connected} onClick={() => setAsked(me)}>
          {t("leave")}
        </Button>
      )}
      <Leave
        person={asked}
        name={asked ? (names.get(asked.userId) ?? "") : ""}
        onClose={() => setAsked(undefined)}
      />
    </Below>
  );
}

/** Takes someone out of the campaign, or the person who asks. */
function Leave({ person, name, onClose }: { person: Person | undefined; name: string; onClose: () => void }) {
  const { overview, connected } = useCampaign();
  const client = useQueryClient();
  const [, navigate] = useLocation();
  const isMe = person?.userId === overview.you.userId;
  const remove = useCampaignChange("DELETE /campaigns/{campaignId}/members/{userId}", {
    touches: ["characters", "notes", "items"],
    onDone: (_member, { params }) => {
      onClose();
      if (params?.userId !== overview.you.userId) return;
      void client.invalidateQueries({ queryKey: CAMPAIGNS });
      navigate("/campaigns", { replace: true });
    },
  });
  const close = () => {
    remove.reset();
    onClose();
  };
  const isPlayer = person !== undefined && !isGm(person);
  return (
    <Dialog
      title={isMe ? t("leaveSure", { title: overview.campaign.title }) : t("removeSure", { name })}
      open={person !== undefined}
      onClose={close}
      actions={
        <>
          <Button onClick={close}>{t("keep")}</Button>
          <Button
            look="danger"
            busy={remove.isPending}
            disabled={!connected}
            onClick={() => person && remove.mutate({ params: { userId: person.userId } })}
          >
            {t(isMe ? "leaveNow" : "remove")}
          </Button>
        </>
      }
    >
      <p>{t(isMe ? "leaveText" : "removeText")}</p>
      {isPlayer && <p>{t(isMe ? "goHomeWithYou" : "goHome")}</p>}
      {remove.error && <Problem error={remove.error} />}
    </Dialog>
  );
}
