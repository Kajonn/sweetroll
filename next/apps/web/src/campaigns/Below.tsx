import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { texts } from "../i18n/texts.ts";
import { IconLink } from "../shell/links.tsx";
import { Screen } from "../shell/Screen.tsx";
import { useCampaign } from "./CampaignContext.ts";
import { CampaignNotices } from "./CampaignNotices.tsx";

const t = texts("below", { back: "Back to {name}" });

/** A screen that opens from Prepare, or from the campaign for a player, and leads back there. */
export function Below({
  title,
  detail,
  to,
  actions,
  children,
}: {
  title: string;
  detail?: ReactNode;
  /** Where it leads back to, when that is another screen of the campaign. */
  to?: { name: string; path: string };
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { home, gm, overview } = useCampaign();
  const { title: campaign } = overview.campaign;
  const back = to ?? { name: campaign, path: gm ? `${home}/prepare` : home };
  return (
    <Screen
      title={title}
      detail={detail ?? campaign}
      before={<IconLink to={back.path} label={t("back", { name: back.name })} icon={ArrowLeft} />}
      actions={actions}
    >
      <CampaignNotices />
      {children}
    </Screen>
  );
}
