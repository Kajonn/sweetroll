import { useState } from "react";
import { Button } from "../../design/Button.tsx";
import { List, Row } from "../../design/List.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { texts } from "../../i18n/texts.ts";
import { linkTo } from "../../shell/links.tsx";
import styles from "./builder.module.css";
import type { Finding } from "./places.ts";

// What the builder asks now and then. It loads after the screen.

const t = texts("builderQuestions", {
  problems: "What is wrong with the draft",
  conflict: "The draft was changed somewhere else",
  conflictText:
    "What you did here is not saved. Choose which draft goes on. You can undo afterwards to get this one back.",
  mine: "Keep what is here",
  theirs: "Take the other one",
});

/** What keeps a draft from being saved or published, each with a link to where it is corrected. */
export function Problems({
  open,
  findings,
  text,
  home,
  onClose,
}: {
  open: boolean;
  findings: readonly Finding[];
  text: string;
  home: string;
  onClose: () => void;
}) {
  return (
    <Dialog title={t("problems")} open={open} onClose={onClose}>
      <p>{text}</p>
      {/* Any of the links goes to where it is corrected. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a link makes a click of the Enter key. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the links inside are what is pressed. */}
      <div onClick={(event) => (event.target as Element).closest("a") && onClose()}>
        <List label={t("problems")}>
          {findings.map(({ about, message, to }) => (
            <Row
              key={`${to} ${message}`}
              title={about}
              detail={<span className={styles.message}>{message}</span>}
              open={(content, className) => linkTo(`${home}/${to}`)(content, className)}
            />
          ))}
        </List>
      </div>
    </Dialog>
  );
}

/** Two devices changed the draft. Only a person knows which of the two goes on. */
export function Conflict({
  open,
  onMine,
  onTheirs,
}: {
  open: boolean;
  onMine: () => void;
  onTheirs: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [away, setAway] = useState(false);
  return (
    <Dialog
      title={t("conflict")}
      open={open && !away}
      onClose={() => setAway(open)}
      actions={
        <>
          <Button onClick={onMine}>{t("mine")}</Button>
          <Button
            look="primary"
            busy={busy}
            onClick={() => {
              setBusy(true);
              void onTheirs().finally(() => setBusy(false));
            }}
          >
            {t("theirs")}
          </Button>
        </>
      }
    >
      <p>{t("conflictText")}</p>
    </Dialog>
  );
}
