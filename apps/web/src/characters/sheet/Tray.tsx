import type { ReactNode } from "react";
import styles from "./sheet.module.css";

/** Holds the last result at the bottom of a phone, where it is always in sight. */
export const Tray = ({ children }: { children: ReactNode }) => (
  <div ref={covers} className={styles.tray}>
    {children}
  </div>
);

/** Holds the last result beside what someone plays with, on a larger screen. */
export const Beside = ({ children }: { children: ReactNode }) => (
  <div className={styles.beside}>{children}</div>
);

/** Says how much of the screen it lies over, so that nothing gets the focus behind it. */
function covers(tray: HTMLElement | null) {
  if (tray === null) return;
  const { style } = document.documentElement;
  const sizes = new ResizeObserver(() => style.setProperty("--covered", `${tray.offsetHeight}px`));
  sizes.observe(tray);
  return () => {
    sizes.disconnect();
    style.removeProperty("--covered");
  };
}
