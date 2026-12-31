import { Archive, CloudAlert, Eye, RefreshCw } from "lucide-react";
import { Button } from "../design/Button.tsx";
import { Notice } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { LinkButton } from "../shell/links.tsx";
import type { CharacterState } from "../sync/character-sync.ts";

const t = texts("readOnly", {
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

/** Why nothing on a sheet can be changed right now. */
export default function ReadOnly({
  state: { play, readOnly },
  onTryAgain,
  managed,
}: {
  state: CharacterState;
  onTryAgain: () => void;
  /** The screen is Manage, and not the sheet. */
  managed: boolean;
}) {
  if (readOnly === "storage")
    return (
      <Notice
        tone="danger"
        icon={CloudAlert}
        title={t("storage")}
        action={
          <Button icon={RefreshCw} onClick={onTryAgain}>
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
  return null;
}
