import { WifiOff } from "lucide-react";
import { Notice } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { Part, page } from "../shell/pages.ts";
import { Problem } from "../shell/Problem.tsx";
import type { CharacterState, CharacterSync } from "../sync/character-sync.ts";

const t = texts("sheetNotices", {
  offline: "You are offline",
  offlineText: "Rolls need a connection. Everything else is saved here and sent later.",
  offlineManaged: "The name, the picture and the rules can be changed again with a connection.",
});

/** Seldom needed, so it is not loaded with every sheet. */
const READ_ONLY = page(() => import("./ReadOnly.tsx"));

/** Why a sheet cannot be changed right now, or not all of it. The most important one alone. */
export function SheetNotices({
  state,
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
  const { play, readOnly, problem } = state;
  if (readOnly || (play && !play.playable))
    return <Part page={READ_ONLY} state={state} onTryAgain={() => void sync.editAgain()} managed={managed} />;
  if (!connected)
    return (
      <Notice icon={WifiOff} title={t("offline")}>
        {t(managed ? "offlineManaged" : "offlineText")}
      </Notice>
    );
  return problem ? <Problem error={problem} onRetry={() => void sync.refresh()} /> : null;
}
