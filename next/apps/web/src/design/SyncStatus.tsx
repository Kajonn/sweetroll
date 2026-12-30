import { Check, CloudAlert, CloudOff, CloudUpload, LoaderCircle, type LucideIcon, Lock } from "lucide-react";
import { texts } from "../i18n/texts.ts";
import { classes } from "./classes.ts";
import styles from "./SyncStatus.module.css";

const t = texts("sync", {
  loading: "Loading",
  saving: "Saving",
  pending: "Changes pending",
  saved: "Saved",
  confirming: "Confirming the last change",
  review: "Needs review before continuing",
  correction: "A value needs correction",
  signIn: "Sign in again to continue",
  onlineOnly: "Available online only",
  storage: "Local storage unavailable; changes are not saved",
  gone: "This character is unavailable",
});

export type SyncState =
  | "loading"
  | "saving"
  | "pending"
  | "saved"
  | "confirming"
  | "review"
  | "correction"
  | "signIn"
  | "onlineOnly"
  | "storage"
  | "gone";

const ICONS: Record<SyncState, LucideIcon> = {
  loading: LoaderCircle,
  saving: CloudUpload,
  pending: CloudOff,
  saved: Check,
  confirming: LoaderCircle,
  review: CloudAlert,
  correction: CloudAlert,
  signIn: Lock,
  onlineOnly: CloudUpload,
  storage: CloudAlert,
  gone: Lock,
};
const ASKS: ReadonlySet<SyncState> = new Set(["review", "correction", "signIn", "storage"]);

/** The one line that says whether everything is saved. It is a button when someone has to act. */
export function SyncStatus({ state, onAct }: { state: SyncState; onAct?: () => void }) {
  const Icon = ICONS[state];
  const asks = ASKS.has(state);
  const content = (
    <>
      <Icon size={16} aria-hidden />
      <span>{t(state)}</span>
    </>
  );
  return (
    <div role="status" className={styles.status}>
      {asks && onAct ? (
        <button type="button" className={classes(styles.line, styles.asks)} onClick={onAct}>
          {content}
        </button>
      ) : (
        <span className={classes(styles.line, asks && styles.asks)}>{content}</span>
      )}
    </div>
  );
}
