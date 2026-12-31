import type { SystemPresentation } from "@sweetroll/rules/schema";
import type { ReactNode } from "react";
import styles from "./SystemLook.module.css";

/** What belongs to a system has the colors and the shapes that the system chose. */
export function SystemLook({ of, children }: { of: SystemPresentation | undefined; children: ReactNode }) {
  return (
    <div className={styles.look} data-color={of?.colorPreset ?? "default"} data-look={of?.componentStyle}>
      {children}
    </div>
  );
}
