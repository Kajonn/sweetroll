import { useLocation } from "wouter";
import { useChange } from "../../api/change.ts";
import { texts } from "../../i18n/texts.ts";
import { Below } from "../Below.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { campaignKey } from "../data.ts";
import { ChoosePicture } from "./ChoosePicture.tsx";

const t = texts("newScene", {
  title: "New scene",
  detail: "Everything on it starts under the fog, and only GMs see it until you show it.",
  back: "Scenes",
  make: "Make the scene",
});

/** Makes a scene of a picture. */
export default function NewScene() {
  const { campaignId, home } = useCampaign();
  const [, go] = useLocation();
  const create = useChange("POST /campaigns/{campaignId}/scenes", {
    touches: [campaignKey(campaignId, "scenes"), campaignKey(campaignId, "overview")],
    onDone: ({ sceneId }) => go(`${home}/scenes/${sceneId}`, { replace: true }),
  });
  return (
    <Below title={t("title")} detail={t("detail")} to={{ name: t("back"), path: `${home}/scenes` }}>
      <ChoosePicture
        action={t("make")}
        busy={create.isPending}
        error={create.error}
        onChoose={(backgroundFileId) => create.mutate({ params: { campaignId }, body: { backgroundFileId } })}
      />
    </Below>
  );
}
