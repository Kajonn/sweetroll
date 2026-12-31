import type { InvitationPage, IssuedInvitation } from "@sweetroll/contracts";
import { Check, Copy, EllipsisVertical, RefreshCw, Share, Undo2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useCall } from "../../api/client.ts";
import { allPages } from "../../api/pages.ts";
import { Button } from "../../design/Button.tsx";
import { SelectField, TextField } from "../../design/Field.tsx";
import { Group } from "../../design/Frame.tsx";
import { List, Row } from "../../design/List.tsx";
import { More } from "../../design/More.tsx";
import { Menu } from "../../design/Overlay.tsx";
import { Empty, Notice, Section } from "../../design/Surface.tsx";
import { formatTime, texts } from "../../i18n/texts.ts";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { Below } from "../Below.tsx";
import { useCampaign, useCampaignRead } from "../CampaignContext.ts";
import { useCampaignChange } from "../change.ts";
import { linkOf } from "../invitation-link.ts";
import { nameIn } from "../people.ts";

const t = texts("invitations", {
  title: "Invitations",
  back: "Members",
  make: "Invite someone",
  makeText: "You get a link that lets one person join. Send it to them yourself.",
  as: "They join as",
  player: "Player",
  co_gm: "Co-GM: sees everything and runs the campaign with you",
  lasts: "The link works for",
  days: { one: "{count} day", other: "{count} days" },
  create: "Make the link",
  link: "The link",
  linkText: "You see it only now. If it gets lost, make a new link for the invitation.",
  copy: "Copy the link",
  copied: "Copied",
  share: "Share",
  shareText: "Join {title}",
  lost: "The link was made, but it got lost on the way",
  lostText: "Make a new link for the invitation in the list.",
  open: "Open invitations",
  noneOpen: "Nobody has a link that works",
  for_player: "For a player",
  for_co_gm: "For a co-GM",
  until: "Until {time}",
  by: "made by {name}",
  byYou: "made by you",
  more: "More for the invitation until {time}",
  renew: "New link",
  revoke: "Take back",
  earlier: "Earlier invitations",
  accepted: "Accepted",
  declined: "Declined",
  revoked: "Taken back",
  pending: "Ran out",
});

const DAY_MS = 86_400_000;
const DAYS = [1, 7, 30] as const;

type Invitation = InvitationPage["invitations"][number];
type Role = Invitation["intendedRole"];

const timeOf = (time: string) => formatTime(time, { dateStyle: "medium", timeStyle: "short" });

const until = (days: number) => ({
  // A little less than the most that the server takes, whose clock may differ.
  expiresAt: new Date(Date.now() + days * DAY_MS - 60_000).toISOString(),
});

/** The links that let people into the campaign. */
export default function Invitations() {
  const call = useCall();
  const { campaignId, home, open, connected } = useCampaign();
  const { data, error, refetch } = useCampaignRead(["invitations"], (signal) =>
    allPages<Invitation>(async (cursor) => {
      const query = { limit: 100, ...(cursor !== undefined && { cursor }) };
      const input = { params: { campaignId }, query };
      const page = await call("GET /campaigns/{campaignId}/invitations", input, { signal });
      return { items: page.invitations, nextCursor: page.nextCursor };
    }),
  );
  const [made, setMade] = useState<IssuedInvitation>();
  const renew = useCampaignChange("POST /campaigns/{campaignId}/invitations/{invitationId}/rotate", {
    touches: ["invitations"],
    onDone: setMade,
  });
  const revoke = useCampaignChange("POST /campaigns/{campaignId}/invitations/{invitationId}/revoke", {
    touches: ["invitations"],
    onDone: ({ invitationId }) =>
      setMade((shown) => (shown?.invitationId === invitationId ? undefined : shown)),
  });
  const now = Date.now();
  const isOpen = ({ status, expiresAt }: Invitation) => status === "pending" && Date.parse(expiresAt) > now;
  const working = data?.filter(isOpen) ?? [];
  const earlier = data?.filter((invitation) => !isOpen(invitation)) ?? [];
  const failed = renew.error ?? revoke.error;
  return (
    <Below title={t("title")} to={{ name: t("back"), path: `${home}/members` }}>
      {open && <Invite onMade={setMade} />}
      {made && <Link key={made.token ?? made.invitationId} invitation={made} />}
      {failed && <Problem error={failed} />}
      <Section title={t("open")}>
        {!data && (error ? <Problem error={error} onRetry={() => void refetch()} /> : <Loading />)}
        {data && working.length === 0 && <Empty title={t("noneOpen")} />}
        {working.length > 0 && (
          <List label={t("open")}>
            {working.map((invitation) => {
              const { invitationId, invitationRevision, expiresAt } = invitation;
              const params = { invitationId };
              const expectedInvitationRevision = invitationRevision;
              return (
                <InvitationRow
                  key={invitationId}
                  invitation={invitation}
                  after={
                    open &&
                    connected && (
                      <Menu
                        label={t("more", { time: timeOf(expiresAt) })}
                        icon={EllipsisVertical}
                        items={[
                          {
                            label: t("renew"),
                            icon: RefreshCw,
                            onSelect: () => renew.mutate({ params, body: { expectedInvitationRevision } }),
                          },
                          {
                            label: t("revoke"),
                            icon: Undo2,
                            danger: true,
                            onSelect: () => revoke.mutate({ params, body: { expectedInvitationRevision } }),
                          },
                        ]}
                      />
                    )
                  }
                />
              );
            })}
          </List>
        )}
      </Section>
      {earlier.length > 0 && (
        <More label={t("earlier")}>
          <List label={t("earlier")}>
            {earlier.map((invitation) => (
              <InvitationRow
                key={invitation.invitationId}
                invitation={invitation}
                state={t(invitation.status)}
              />
            ))}
          </List>
        </More>
      )}
    </Below>
  );
}

function InvitationRow({
  invitation: { intendedRole, expiresAt, issuedBy, createdAt },
  state,
  after,
}: {
  invitation: Invitation;
  state?: string;
  after?: ReactNode;
}) {
  const { overview } = useCampaign();
  const isKnown = overview.people.some(({ userId }) => userId === issuedBy);
  const isYou = issuedBy === overview.you.userId;
  const by = isYou ? t("byYou") : t("by", { name: nameIn(overview, issuedBy) });
  return (
    <Row
      title={t(`for_${intendedRole}`)}
      detail={[
        state ?? t("until", { time: timeOf(expiresAt) }),
        ...(state ? [formatTime(createdAt, { dateStyle: "medium" })] : []),
        ...(isKnown ? [by] : []),
      ].join(" · ")}
      after={after}
    />
  );
}

function Invite({ onMade }: { onMade: (invitation: IssuedInvitation) => void }) {
  const { overview, connected } = useCampaign();
  const isOwner = overview.you.role === "owner";
  const [role, setRole] = useState<Role>("player");
  const [days, setDays] = useState(7);
  const issue = useCampaignChange("POST /campaigns/{campaignId}/invitations", {
    touches: ["invitations"],
    onDone: onMade,
  });
  return (
    <Section title={t("make")}>
      <p>{t("makeText")}</p>
      {isOwner && (
        <SelectField label={t("as")} value={role} onChange={(event) => setRole(event.target.value as Role)}>
          <option value="player">{t("player")}</option>
          <option value="co_gm">{t("co_gm")}</option>
        </SelectField>
      )}
      <SelectField label={t("lasts")} value={days} onChange={(event) => setDays(Number(event.target.value))}>
        {DAYS.map((count) => (
          <option key={count} value={count}>
            {t("days", { count })}
          </option>
        ))}
      </SelectField>
      {issue.error && <Problem error={issue.error} />}
      <Group>
        <Button
          look="primary"
          busy={issue.isPending}
          disabled={!connected}
          onClick={() => issue.mutate({ body: { intendedRole: role, ...until(days) } })}
        >
          {t("create")}
        </Button>
      </Group>
    </Section>
  );
}

/** The link, on the only occasion that anyone sees it. */
function Link({ invitation: { token } }: { invitation: IssuedInvitation }) {
  const { overview } = useCampaign();
  const [copied, setCopied] = useState(false);
  if (token === undefined)
    return (
      <Notice tone="warn" title={t("lost")}>
        {t("lostText")}
      </Notice>
    );
  const link = linkOf(token);
  const copy = async () => {
    // Not every browser lets a page do it. Then the text is there to be taken by hand.
    await navigator.clipboard?.writeText(link).then(
      () => setCopied(true),
      () => {},
    );
  };
  const share = () => {
    const title = t("shareText", { title: overview.campaign.title });
    // Whoever closes the list of apps has not shared it, which is no problem.
    navigator.share({ title, url: link }).catch(() => {});
  };
  return (
    <Notice tone="ok" title={t("link")}>
      <p>{t("linkText")}</p>
      <TextField label={t("link")} readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
      <Group>
        <Button icon={copied ? Check : Copy} onClick={() => void copy()}>
          {t(copied ? "copied" : "copy")}
        </Button>
        {"share" in navigator && (
          <Button icon={Share} onClick={share}>
            {t("share")}
          </Button>
        )}
      </Group>
    </Notice>
  );
}
