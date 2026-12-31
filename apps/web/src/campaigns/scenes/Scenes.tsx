import { GalleryHorizontalEnd, MonitorOff, MonitorPlay, MonitorSmartphone, Plus } from "lucide-react";
import { useParams } from "wouter";
import { Button } from "../../design/Button.tsx";
import { List, Row } from "../../design/List.tsx";
import { Empty } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { LinkButton, linkTo } from "../../shell/links.tsx";
import { page, Show } from "../../shell/pages.ts";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { Below } from "../Below.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { Way } from "../Way.tsx";
import { type SceneRow, useScenes, useShow } from "./scenes.ts";
import { Thumb } from "./Thumb.tsx";

const t = texts("scenes", {
  title: "Scenes",
  new: "New scene",
  none: "No scenes yet",
  noneText: "A map or a picture that you uncover bit by bit, on a tablet or a screen at the table.",
  around: "For your scenes",
  displays: "Displays",
  noDisplay: "Connect a tablet or a screen at the table",
  connected: { one: "{count} connected", other: "{count} connected" },
  pictures: "Pictures of the campaign",
  picturesText: "What scenes and tokens are made of",
  shown: "On the displays",
  show: "Show",
  showOf: "Show “{name}” on the displays",
  stop: "Stop",
  stopOf: "Stop showing “{name}”",
});

const EDITOR = page(() => import("./Editor.tsx"));
const NEW = page(() => import("./NewScene.tsx"));
const PICTURES = page(() => import("./Pictures.tsx"));

/** The scenes of a campaign, one of them, or what they are made of. */
export default function Scenes() {
  const { item } = useParams<{ item?: string }>();
  if (item === undefined) return <AllScenes />;
  const page = item === "new" ? NEW : item === "pictures" ? PICTURES : EDITOR;
  return <Show key={item} page={page} />;
}

function AllScenes() {
  const { campaignId, home, open, overview } = useCampaign();
  const { data: scenes, error, refetch } = useScenes();
  const shown = useShow();
  const displays = overview.prepared?.displays ?? 0;
  return (
    <Below
      title={t("title")}
      actions={
        open && (
          <LinkButton to={`${home}/scenes/new`} look="primary" icon={Plus}>
            {t("new")}
          </LinkButton>
        )
      }
    >
      {error && !scenes && <Problem error={error} onRetry={() => void refetch()} />}
      {shown.error && <Problem error={shown.error} />}
      {!scenes && !error && <Loading />}
      {scenes?.length === 0 && <Empty title={t("none")}>{t("noneText")}</Empty>}
      {scenes && scenes.length > 0 && (
        <List label={t("title")}>
          {scenes.map((scene) => (
            <SceneRowOf key={scene.sceneId} scene={scene} campaignId={campaignId} shown={shown} />
          ))}
        </List>
      )}
      <List label={t("around")}>
        <Way
          icon={MonitorSmartphone}
          to={`${home}/displays`}
          title={t("displays")}
          detail={displays === 0 ? t("noDisplay") : t("connected", { count: displays })}
        />
        <Way
          icon={GalleryHorizontalEnd}
          to={`${home}/scenes/pictures`}
          title={t("pictures")}
          detail={t("picturesText")}
        />
      </List>
    </Below>
  );
}

function SceneRowOf({
  scene: { sceneId, backgroundFileId, name },
  campaignId,
  shown,
}: {
  scene: SceneRow;
  campaignId: string;
  shown: ReturnType<typeof useShow>;
}) {
  const { home, open, connected, overview } = useCampaign();
  const isShown = overview.prepared?.shownSceneId === sceneId;
  return (
    <Row
      title={name}
      detail={isShown && t("shown")}
      before={<Thumb campaignId={campaignId} fileId={backgroundFileId} />}
      open={linkTo(`${home}/scenes/${sceneId}`)}
      after={
        open && (
          <Button
            icon={isShown ? MonitorOff : MonitorPlay}
            aria-label={t(isShown ? "stopOf" : "showOf", { name })}
            disabled={!connected}
            busy={shown.asked === (isShown ? null : sceneId)}
            onClick={() => shown.show(isShown ? null : sceneId)}
          >
            {t(isShown ? "stop" : "show")}
          </Button>
        )
      }
    />
  );
}
