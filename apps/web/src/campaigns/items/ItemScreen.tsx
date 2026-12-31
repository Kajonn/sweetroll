import type { CampaignTemplate } from "@sweetroll/contracts";
import { Archive, Ellipsis, Pencil, Undo2 } from "lucide-react";
import { useState } from "react";
import { useLocation, useParams } from "wouter";
import { ApiError } from "../../api/call.ts";
import { useChange } from "../../api/change.ts";
import { useCall } from "../../api/client.ts";
import { Button } from "../../design/Button.tsx";
import { Menu } from "../../design/Overlay.tsx";
import { Empty, Notice } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { linkTo } from "../../shell/links.tsx";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { Below } from "../Below.tsx";
import { useCampaign, useCampaignRead } from "../CampaignContext.ts";
import { noteAudienceName } from "../notes/notes.ts";
import { nameIn } from "../people.ts";
import { AboutItem } from "./AboutItem.tsx";
import { ItemForm, useUnsavedItem } from "./ItemForm.tsx";
import { ItemPicture } from "./ItemPicture.tsx";
import { kindName, useBases, useTouched } from "./items.ts";

const t = texts("campaignItem", {
  items: "Campaign items",
  item: "Campaign item",
  new: "New campaign item",
  gone: "This item is not here",
  goneText: "It was archived, or it is not for you any more.",
  all: "Go to the items",
  edit: "Edit",
  more: "More",
  archive: "Archive",
  recover: "Recover",
  archived: "This item is archived",
  archivedText: "Players do not see it, and nobody can add it to a sheet. What is on a sheet stays.",
  times: "{count} at once",
  like: "Works like {name}",
  notReady: "It can go on a sheet once all players see it.",
});

const useBack = () => ({ name: t("items"), path: `${useCampaign().home}/items` });

/** One item of the campaign, or a new one. */
export default function Item() {
  const { item = "" } = useParams<{ item?: string }>();
  return item === "new" ? <NewItem /> : <ItemScreen key={item} templateId={item} />;
}

export function NewItem() {
  const [, navigate] = useLocation();
  const back = useBack();
  return (
    <Below title={t("new")} to={back}>
      <ItemForm
        item={null}
        onSaved={({ templateId }) => navigate(`${back.path}/${templateId}`, { replace: true })}
        onCancel={() => navigate(back.path, { replace: true })}
      />
    </Below>
  );
}

/** An item, to look at and for GMs to change. */
export function ItemScreen({ templateId }: { templateId: string }) {
  const call = useCall();
  const back = useBack();
  const { campaignId } = useCampaign();
  const {
    data: item,
    error,
    refetch,
  } = useCampaignRead(["items", templateId], (signal) =>
    call(
      "GET /campaigns/{campaignId}/item-templates/{templateId}",
      { params: { campaignId, templateId } },
      { signal },
    ),
  );
  if (error instanceof ApiError && [400, 403, 404].includes(error.status))
    return (
      <Below title={t("item")} to={back}>
        <Empty title={t("gone")} action={linkTo(back.path)(t("all"))}>
          {t("goneText")}
        </Empty>
      </Below>
    );
  if (item === undefined)
    return (
      <Below title={t("item")} to={back}>
        {error ? <Problem error={error} onRetry={() => void refetch()} /> : <Loading />}
      </Below>
    );
  return <OneItem item={item} />;
}

function OneItem({ item }: { item: CampaignTemplate }) {
  const { campaignId, gm, open, connected, overview } = useCampaign();
  const back = useBack();
  const [unsaved] = useUnsavedItem(campaignId, item);
  const [editing, setEditing] = useState(unsaved !== undefined);
  const archive = useArchive();
  const recover = useChange("POST /campaigns/{campaignId}/item-templates/{templateId}/recover", {
    touches: useTouched("items", "overview"),
  });
  const { audience, content, grants, kind, revision, status, templateId } = item;
  const isActive = status === "active";
  if (editing && isActive && gm)
    return (
      <Below title={content.name} to={back}>
        <ItemForm item={item} onSaved={() => setEditing(false)} onCancel={() => setEditing(false)} />
      </Below>
    );
  const readers = grants.map(({ userId }) => nameIn(overview, userId)).join(", ");
  const { defaultQuantity = 1 } = content;
  const detail = [
    kindName(kind),
    ...(defaultQuantity > 1 ? [t("times", { count: defaultQuantity })] : []),
    ...(gm ? [`${noteAudienceName(audience)}${readers && `: ${readers}`}`] : []),
  ];
  return (
    <Below
      title={content.name}
      detail={
        <>
          {detail.join(" · ")}
          {gm && content.base && <Like item={item} />}
        </>
      }
      to={back}
      actions={
        gm &&
        open &&
        isActive && (
          <>
            <Button icon={Pencil} onClick={() => setEditing(true)}>
              {t("edit")}
            </Button>
            <ItemPicture item={item} />
            <Menu
              label={t("more")}
              icon={Ellipsis}
              items={[{ label: t("archive"), icon: Archive, danger: true, onSelect: () => archive.of(item) }]}
            />
          </>
        )
      }
    >
      {archive.error && <Problem error={archive.error} />}
      {recover.error && <Problem error={recover.error} />}
      {!isActive && (
        <Notice
          title={t("archived")}
          action={
            open && (
              <Button
                icon={Undo2}
                disabled={!connected}
                busy={recover.isPending}
                onClick={() =>
                  recover.mutate({
                    params: { campaignId, templateId },
                    body: { expectedTemplateRevision: revision },
                  })
                }
              >
                {t("recover")}
              </Button>
            )
          }
        >
          {t("archivedText")}
        </Notice>
      )}
      {gm && isActive && audience !== "all_players" && <p>{t("notReady")}</p>}
      <AboutItem of={item} />
    </Below>
  );
}

/** What the rules have that it works like. Only GMs can ask for that. */
function Like({ item: { content, kind } }: { item: CampaignTemplate }) {
  const { data } = useBases();
  const base = data?.find(({ id, kind: other }) => id === content.base?.templateId && other === kind);
  return base && ` · ${t("like", { name: base.label })}`;
}

/** Takes the item out of the campaign. The list says so, and gives it back. */
function useArchive() {
  const { campaignId, home } = useCampaign();
  const [, navigate] = useLocation();
  const change = useChange("POST /campaigns/{campaignId}/item-templates/{templateId}/archive", {
    onDone: (archived) => navigate(`${home}/items`, { state: { archived } }),
    touches: useTouched("items", "overview"),
  });
  return {
    error: change.error,
    of: ({ templateId, revision }: CampaignTemplate) =>
      change.mutate({
        params: { campaignId, templateId },
        body: { expectedTemplateRevision: revision },
      }),
  };
}
