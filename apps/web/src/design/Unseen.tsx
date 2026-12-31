import type { ReactNode } from "react";
import styles from "./Unseen.module.css";

/** Words that only a screen reader needs. */
export const Unseen = ({ children }: { children: ReactNode }) => (
  <span className={styles.unseen}>{children}</span>
);
