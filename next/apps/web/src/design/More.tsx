import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./More.module.css";

/** What few people need, behind a line that says what it is. */
export function More({ label, open, children }: { label: string; open?: boolean; children: ReactNode }) {
  return (
    <details className={styles.more} open={open}>
      <summary>
        <ChevronRight size={18} aria-hidden />
        {label}
      </summary>
      <div className={styles.inside}>{children}</div>
    </details>
  );
}
