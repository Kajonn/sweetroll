import { Archive, CloudAlert, Eye, RefreshCw, WifiOff } from "lucide-react";
import { Button } from "../design/Button.tsx";
import { Notice } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { LinkButton } from "../shell/links.tsx";
import { Problem } from "../shell/Problem.tsx";
import type { CharacterState, CharacterSync } from "../sync/character-sync.ts";

const t = texts("sheetNotices", {
  offline: "You are offline",
  offlineText: "Rolls need a connection. Everything else is saved here and sent later.",
  offlineManaged: "The name, the picture and the rules can be changed again with a connection.",
  archived: "This character is archived",
  archivedText: "It can be read. Recover it to play it again.",
  manage: "Go to Manage",
  archivedCampaign: "The campaign of this character is archived",
  archivedCampaignText: "The character can be read, but not played.",
  elsewhere: "This character is open in another tab",
  elsewhereText: "You can change it there. Here you see every change.",
  storage: "Changes cannot be saved on this device",
  storageText: "Nothing can be changed until the browser lets Sweetroll store something.",
  tryAgain: "Try saving again",
  unsupported: "This browser cannot keep changes safe",
  unsupportedText: "You can read the character. To change it, use a newer browser.",
});

/** Why a sheet cannot be changed right now, or not all of it. The most important one alone. */
export function SheetNotices({
  state: { play, readOnly, problem },
  sync,
  connected,
  managed = false,
}: {
  state: CharacterState;
  sync: CharacterSync;
  connected: boolean;
  /** The screen is Manage, and not the sheet. */
  managed?: boolean;
}) {
  if (readOnly === "storage")
    return (
      <Notice
        tone="danger"
        icon={CloudAlert}
        title={t("storage")}
        action={
          <Button icon={RefreshCw} onClick={() => void sync.editAgain()}>
            {t("tryAgain")}
          </Button>
        }
      >
        {t("storageText")}
      </Notice>
    );
  if (readOnly === "elsewhere" || readOnly === "unsupported")
    return (
      <Notice icon={Eye} title={t(readOnly)}>
        {t(`${readOnly}Text`)}
      </Notice>
    );
  if (play && !play.playable) {
    const { lifecycle, characterId } = play.character;
    const what = lifecycle === "archived" ? "archived" : "archivedCampaign";
    const leads = what === "archived" && play.rights.manage && !managed;
    return (
      <Notice
        icon={Archive}
        title={t(what)}
        action={leads && <LinkButton to={`/characters/${characterId}/manage`}>{t("manage")}</LinkButton>}
      >
        {t(`${what}Text`)}
      </Notice>
    );
  }
  if (!connected)
    return (
      <Notice icon={WifiOff} title={t("offline")}>
        {t(managed ? "offlineManaged" : "offlineText")}
      </Notice>
    );
  return problem ? <Problem error={problem} onRetry={() => void sync.refresh()} /> : null;
}
