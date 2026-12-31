import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { texts } from "../i18n/texts.ts";
import styles from "./Frame.module.css";

const t = texts("frame", { places: "Main", skip: "Skip to the content" });

export type Place = {
  name: string;
  icon: LucideIcon;
  current: boolean;
  link: (content: ReactNode, current: boolean) => ReactNode;
};

/**
 * What stands around every screen. The places are at the bottom of a phone,
 * where a thumb reaches them, and in the one header row of a larger screen.
 */
export function Frame({
  brand,
  places,
  children,
}: {
  brand: ReactNode;
  places: readonly Place[];
  children: ReactNode;
}) {
  return (
    <div className={styles.frame}>
      <a className={styles.skip} href="#content">
        {t("skip")}
      </a>
      {places.length > 0 && (
        <header className={styles.bar}>
          <div className={styles.brand}>{brand}</div>
          <nav aria-label={t("places")}>
            <ul>
              {places.map(({ name, icon: Icon, current, link }) => (
                <li key={name}>
                  {link(
                    <>
                      <Icon size={22} aria-hidden />
                      <span>{name}</span>
                    </>,
                    current,
                  )}
                </li>
              ))}
            </ul>
          </nav>
        </header>
      )}
      <main id="content" className={styles.content} tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}

/** The top of a screen: what it is, its state and what else can be done here. */
export function PageHead({
  title,
  detail,
  before,
  actions,
}: {
  title: string;
  detail?: ReactNode;
  before?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className={styles.head}>
      {before}
      <div className={styles.headText}>
        <h1>{title}</h1>
        {detail && <div className={styles.headDetail}>{detail}</div>}
      </div>
      {actions && <div className={styles.headActions}>{actions}</div>}
    </div>
  );
}

/** Parts of a screen: under each other on a phone, side by side where there is room. */
export function Columns({ main, side }: { main: ReactNode; side: ReactNode }) {
  return (
    <div className={styles.columns}>
      <div className={styles.column}>{main}</div>
      <div className={styles.column}>{side}</div>
    </div>
  );
}

export function Stack({ children }: { children: ReactNode }) {
  return <div className={styles.stack}>{children}</div>;
}

/** Small controls side by side. Each is as wide as its words need, and wraps when there is no room. */
export function Group({ children }: { children: ReactNode }) {
  return <div className={styles.group}>{children}</div>;
}
