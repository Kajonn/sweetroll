import { Archive, WifiOff } from "lucide-react";
import { Notice } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { LinkButton } from "../shell/links.tsx";
import { useCampaign } from "./CampaignContext.ts";

const t = texts("campaignNotices", {
  offline: "There is no connection",
  offlineText: "You see the campaign as it was. Nothing in it can be changed until the connection is back.",
  archived: "This campaign is archived",
  archivedText: "It can be read, but nothing in it can be played or changed.",
  settings: "Go to the settings",
});

/** Why nothing in the campaign can be changed right now. */
export function CampaignNotices() {
  const { connected, open, gm, home } = useCampaign();
  return (
    <>
      {!connected && (
        <Notice tone="warn" icon={WifiOff} title={t("offline")}>
          {t("offlineText")}
        </Notice>
      )}
      {!open && (
        <Notice
          icon={Archive}
          title={t("archived")}
          action={gm && <LinkButton to={`${home}/settings`}>{t("settings")}</LinkButton>}
        >
          {t("archivedText")}
        </Notice>
      )}
    </>
  );
}
