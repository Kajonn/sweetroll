import { Trash2 } from "lucide-react";
import { useState } from "react";
import { ApiError } from "../../api/call.ts";
import { useChange } from "../../api/change.ts";
import { Button, IconButton } from "../../design/Button.tsx";
import { List, Row } from "../../design/List.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { Empty, Notice } from "../../design/Surface.tsx";
import { formatNumber, texts } from "../../i18n/texts.ts";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { Below } from "../Below.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { campaignKey } from "../data.ts";
import { type Picture, usePictures, useScenes } from "./scenes.ts";
import { Thumb } from "./Thumb.tsx";

const t = texts("campaignPictures", {
  title: "Pictures of the campaign",
  back: "Scenes",
  detail: "Maps and tokens. New ones come with a new scene or token.",
  none: "No pictures yet",
  size: "{width} × {height}, {megabytes} MB",
  used: "Used by a scene",
  delete: "Delete",
  deleteOf: "Delete “{name}”",
  sure: "The picture is gone for good. A scene or a token that you make later cannot use it.",
  keep: "Keep it",
  inUse: "A scene or a token uses this picture",
  inUseText: "Take it off there first.",
});

/** What the scenes of a campaign are made of, to throw away what no scene uses. */
export default function Pictures() {
  const { campaignId, home, open, connected } = useCampaign();
  const { data: pictures, error, refetch } = usePictures();
  const used = new Set(useScenes().data?.map(({ backgroundFileId }) => backgroundFileId));
  const [asked, setAsked] = useState<Picture>();
  const remove = useChange("DELETE /campaigns/{campaignId}/images/{fileId}", {
    touches: [campaignKey(campaignId, "images")],
    onDone: () => setAsked(undefined),
  });
  // A picture itself never changes.
  const isUsed = remove.error instanceof ApiError && remove.error.code === "conflict";
  return (
    <Below title={t("title")} detail={t("detail")} to={{ name: t("back"), path: `${home}/scenes` }}>
      {error && !pictures && <Problem error={error} onRetry={() => void refetch()} />}
      {!pictures && !error && <Loading />}
      {pictures?.length === 0 && <Empty title={t("none")} />}
      {pictures && pictures.length > 0 && (
        <List label={t("title")}>
          {pictures.map((picture) => {
            const { fileId, name, width, height, sizeBytes } = picture;
            const megabytes = formatNumber(Math.max(0.1, Math.round(sizeBytes / 100_000) / 10));
            return (
              <Row
                key={fileId}
                title={name}
                detail={used.has(fileId) ? t("used") : t("size", { width, height, megabytes })}
                before={<Thumb campaignId={campaignId} fileId={fileId} />}
                after={
                  open &&
                  !used.has(fileId) && (
                    <IconButton
                      icon={Trash2}
                      label={t("deleteOf", { name })}
                      disabled={!connected}
                      onClick={() => {
                        remove.reset();
                        setAsked(picture);
                      }}
                    />
                  )
                }
              />
            );
          })}
        </List>
      )}
      <Dialog
        title={t("deleteOf", { name: asked?.name ?? "" })}
        open={asked !== undefined}
        onClose={() => setAsked(undefined)}
        actions={
          <>
            <Button onClick={() => setAsked(undefined)}>{t("keep")}</Button>
            <Button
              look="danger"
              icon={Trash2}
              busy={remove.isPending}
              disabled={!connected}
              onClick={() => {
                if (asked === undefined) return;
                const { fileId, revision: expectedRevision } = asked;
                remove.mutate({ params: { campaignId, fileId }, body: { expectedRevision } });
              }}
            >
              {t("delete")}
            </Button>
          </>
        }
      >
        {isUsed ? (
          <Notice tone="warn" title={t("inUse")} urgent>
            {t("inUseText")}
          </Notice>
        ) : (
          remove.error && <Problem error={remove.error} />
        )}
        <p>{t("sure")}</p>
      </Dialog>
    </Below>
  );
}
