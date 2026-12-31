import { WifiOff } from "lucide-react";
import { Notice } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { Part, page } from "../shell/pages.ts";
import { Problem } from "../shell/Problem.tsx";
import type { CharacterState, CharacterSync } from "../sync/character-sync.ts";

const t = texts("sheetNotices", {
  offline: "You are offline",
  offlineText: "Rolls need a connection. Everything else is saved here and sent later.",
  offlineReadOnly: "What others change shows here when you are back.",
  offlineManaged: "The name, the picture and the rules can be changed again with a connection.",
});

/** Seldom needed, so it is not loaded with every sheet. */
const READ_ONLY = page(() => import("./ReadOnly.tsx"));

/** Why a sheet cannot be changed right now, or not all of it. The page itself tells of an ended sign-in. */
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
  const closed = (readOnly !== undefined && readOnly !== "starting") || play?.playable === false;
  const offline = closed ? "offlineReadOnly" : managed ? "offlineManaged" : "offlineText";
  return (
    <>
      {closed && (
        <Part page={READ_ONLY} state={state} onTryAgain={() => void sync.editAgain()} managed={managed} />
      )}
      {state.sync === "signIn" ? null : !connected ? (
        <Notice icon={WifiOff} title={t("offline")}>
          {t(offline)}
        </Notice>
      ) : (
        problem && <Problem error={problem} onRetry={() => void sync.refresh()} />
      )}
    </>
  );
}
