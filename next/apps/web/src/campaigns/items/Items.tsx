import type { CampaignTemplate } from "@sweetroll/contracts";
import { Eye, Lightbulb, Plus, Undo2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Redirect, useLocation, useParams } from "wouter";
import { useHistoryState } from "wouter/use-browser-location";
import { useChange } from "../../api/change.ts";
import { useCall } from "../../api/client.ts";
import { allPages } from "../../api/pages.ts";
import { Button } from "../../design/Button.tsx";
import { TextField } from "../../design/Field.tsx";
import { List, Row } from "../../design/List.tsx";
import { More } from "../../design/More.tsx";
import { Empty, Notice, Portrait } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { LinkButton, linkTo } from "../../shell/links.tsx";
import { page, Show } from "../../shell/pages.ts";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { AsPlayer } from "../AsPlayer.tsx";
import { Below } from "../Below.tsx";
import { useCampaign, useCampaignRead } from "../CampaignContext.ts";
import { noteAudienceName } from "../notes/notes.ts";
import { kindName, pictureOf, useItems, useTouched } from "./items.ts";

const t = texts("campaignItems", {
  title: "Campaign items",
  new: "New",
  propose: "Propose an item",
  proposals: "Your proposals",
  seeAs: "See as a player",
  find: "Find an item",
  notFound: "No item has this in its name",
  none: "No campaign items yet",
  noneText: "What is only in this campaign: a key, a cursed ring, a spell from an old book.",
  noneForPlayers: "What your GM adds for this campaign is here. You can propose something.",
  noneSeen: "This player sees no campaign items",
  archived: "Archived items",
  noArchived: "There are none.",
  gone: "“{name}” is archived",
  recover: "Recover",
  recoverOf: "Recover “{name}”",
  recovered: "“{name}” is back",
});

const ITEM = page(() => import("./ItemScreen.tsx"));

/** The items of a campaign, one of them, or how they look to someone else. */
export default function Items() {
  const { item } = useParams<{ item?: string }>();
  const { gm, home } = useCampaign();
  if (item === undefined) return <AllItems />;
  if (item === "new" && !gm) return <Redirect to={`${home}/items`} replace />;
  if (item === "seen-by" && gm) return <SeeItemsAs />;
  return <Show page={ITEM} />;
}

/** From here on a search helps more than it takes room. */
const MANY = 12;

function AllItems() {
  const { gm, home, open } = useCampaign();
  const { data: items, error, refetch } = useItems("active");
  const [text, setText] = useState("");
  const [askedArchived, setAskedArchived] = useState(false);
  const recover = useRecover();
  const wanted = text.trim().toLocaleLowerCase();
  const found = items?.filter(({ content }) => content.name.toLocaleLowerCase().includes(wanted)) ?? [];
  return (
    <Below
      title={t("title")}
      actions={
        <>
          {open && (
            <LinkButton
              to={gm ? `${home}/items/new` : `${home}/proposals/new`}
              look="primary"
              icon={gm ? Plus : Lightbulb}
            >
              {t(gm ? "new" : "propose")}
            </LinkButton>
          )}
          {gm ? (
            <LinkButton to={`${home}/items/seen-by`} icon={Eye}>
              {t("seeAs")}
            </LinkButton>
          ) : (
            <LinkButton to={`${home}/proposals`}>{t("proposals")}</LinkButton>
          )}
        </>
      }
    >
      {recover.notice}
      {error && !items && <Problem error={error} onRetry={() => void refetch()} />}
      {!items && !error && <Loading />}
      {items?.length === 0 && <Empty title={t("none")}>{t(gm ? "noneText" : "noneForPlayers")}</Empty>}
      {items && items.length > MANY && (
        <TextField
          label={t("find")}
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      )}
      {items && items.length > 0 && found.length === 0 && <Empty title={t("notFound")} />}
      {found.length > 0 && (
        <List label={t("title")}>
          {found.map((item) => (
            <ItemRow key={item.templateId} item={item} opens />
          ))}
        </List>
      )}
      {gm && (
        <More label={t("archived")} onOpen={() => setAskedArchived(true)}>
          {askedArchived && <Archived onRecover={recover.of} busy={recover.busy} />}
        </More>
      )}
    </Below>
  );
}

function ItemRow({
  item,
  opens = false,
  after,
}: {
  item: CampaignTemplate;
  /** Leads to the item. */
  opens?: boolean;
  after?: ReactNode;
}) {
  const { gm, home } = useCampaign();
  const { audience, content, kind, templateId } = item;
  return (
    <Row
      before={<Portrait name={content.name} src={pictureOf(item, "small")} size="s" />}
      title={content.name}
      detail={[
        kindName(kind),
        ...(gm && audience !== "all_players" ? [noteAudienceName(audience)] : []),
        ...(content.description ? [content.description] : []),
      ].join(" · ")}
      {...(opens && { open: linkTo(`${home}/items/${templateId}`) })}
      after={after}
    />
  );
}

/** The items as one of the players sees them, to be sure before something is shown. */
export function SeeItemsAs() {
  const { home } = useCampaign();
  return (
    <AsPlayer to={{ name: t("title"), path: `${home}/items` }}>
      {(userId) => <Seen key={userId} userId={userId} />}
    </AsPlayer>
  );
}

function Seen({ userId: targetUserId }: { userId: string }) {
  const call = useCall();
  const { campaignId } = useCampaign();
  const { data, error, refetch } = useCampaignRead(["items", "seen-by", targetUserId], (signal) =>
    allPages<CampaignTemplate>(async (cursor) => {
      const body = { targetUserId, limit: 100, ...(cursor !== undefined && { cursor }) };
      const input = { params: { campaignId }, body };
      const answer = await call("POST /campaigns/{campaignId}/item-template-preview", input, { signal });
      return { items: answer.templates, nextCursor: answer.nextCursor };
    }),
  );
  if (!data) return error ? <Problem error={error} onRetry={() => void refetch()} /> : <Loading />;
  if (data.length === 0) return <Empty title={t("noneSeen")} />;
  return (
    <List label={t("title")}>
      {data.map((item) => (
        <ItemRow key={item.templateId} item={item} />
      ))}
    </List>
  );
}

function Archived({
  onRecover,
  busy,
}: {
  onRecover: (item: CampaignTemplate) => void;
  busy: string | undefined;
}) {
  const { open, connected } = useCampaign();
  const { data: items, error, refetch } = useItems("archived");
  if (!items) return error ? <Problem error={error} onRetry={() => void refetch()} /> : <Loading />;
  if (items.length === 0) return <p>{t("noArchived")}</p>;
  return (
    <List label={t("archived")}>
      {items.map((item) => (
        <ItemRow
          key={item.templateId}
          item={item}
          after={
            open && (
              <Button
                icon={Undo2}
                aria-label={t("recoverOf", { name: item.content.name })}
                disabled={!connected}
                busy={busy === item.templateId}
                onClick={() => onRecover(item)}
              >
                {t("recover")}
              </Button>
            )
          }
        />
      ))}
    </List>
  );
}

/** Brings an archived item back, also the one that was archived a moment ago. */
function useRecover() {
  const { campaignId, connected } = useCampaign();
  const [here, navigate] = useLocation();
  const archived = (useHistoryState<{ archived?: CampaignTemplate } | null>() ?? {}).archived;
  const [recovered, setRecovered] = useState<CampaignTemplate>();
  const change = useChange("POST /campaigns/{campaignId}/item-templates/{templateId}/recover", {
    onDone: (item) => {
      setRecovered(item);
      navigate(here, { replace: true });
    },
    touches: useTouched("items", "overview"),
  });
  const of = ({ templateId, revision }: CampaignTemplate) =>
    change.mutate({ params: { campaignId, templateId }, body: { expectedTemplateRevision: revision } });
  const busy = change.isPending ? change.variables.params.templateId : undefined;
  return {
    of,
    busy,
    notice: (
      <>
        {change.error && <Problem error={change.error} />}
        {archived && (
          <Notice
            title={t("gone", { name: archived.content.name })}
            action={
              <Button
                icon={Undo2}
                disabled={!connected}
                busy={busy === archived.templateId}
                onClick={() => of(archived)}
              >
                {t("recover")}
              </Button>
            }
          />
        )}
        {recovered && <Notice tone="ok" title={t("recovered", { name: recovered.content.name })} />}
      </>
    ),
  };
}
