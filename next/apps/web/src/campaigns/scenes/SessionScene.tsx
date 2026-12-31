import { Eye, Images, Pencil } from "lucide-react";
import { Group } from "../../design/Frame.tsx";
import { Badge, Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { SceneMap, Tokens } from "../../scenes/SceneMap.tsx";
import { LinkButton } from "../../shell/links.tsx";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { pictureAddress, useScene } from "./scenes.ts";
import { seenBy } from "./tokens.ts";

const t = texts("sessionScene", {
  title: "Scene",
  shown: "On the displays",
  tokens: "Tokens",
  open: "Open {name}",
  others: "Other scenes",
});

/** The scene that players see now, or the newest one while they see none. */
export default function SessionScene({ sceneId, isShown }: { sceneId: string; isShown: boolean }) {
  const { campaignId, home } = useCampaign();
  const { data: scene, error, refetch } = useScene(sceneId);
  return (
    <Section title={t("title")} aside={isShown && <Badge icon={Eye}>{t("shown")}</Badge>}>
      {!scene && (error ? <Problem error={error} onRetry={() => void refetch()} /> : <Loading />)}
      {scene && (
        <>
          <SceneMap
            room="preview"
            picture={pictureAddress(campaignId, scene.backgroundFileId, "whole")}
            description={scene.name}
            fog={scene.fog}
          >
            <Tokens
              label={t("tokens")}
              tokens={scene.tokens.map((token) => ({
                ...token,
                picture: token.imageFileId && pictureAddress(campaignId, token.imageFileId, "small"),
                unseen: seenBy(token, token, scene.fog) !== "seen",
              }))}
            />
          </SceneMap>
          <Group>
            <LinkButton to={`${home}/scenes/${sceneId}`} look="primary" icon={Pencil}>
              {t("open", { name: scene.name })}
            </LinkButton>
            <LinkButton to={`${home}/scenes`} icon={Images}>
              {t("others")}
            </LinkButton>
          </Group>
        </>
      )}
    </Section>
  );
}
