import type { Choice } from "./choices.ts";
import styles from "./composition.module.css";

/** What the author wrote about the version that someone may move to. */
export const ReleaseNotes = ({ of }: { of: Choice | undefined }) => {
  const notes = of?.version?.releaseNotes;
  return notes ? <p className={styles.notes}>{notes}</p> : null;
};
