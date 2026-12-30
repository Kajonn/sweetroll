import { CircleUser, Drama, LibraryBig, Swords } from "lucide-react";
import type { ReactNode } from "react";
import { type Place, Frame } from "../Frame.tsx";
import { Views } from "../Views.tsx";
import styles from "./wireframes.module.css";

// Screens drawn with the real components and made-up content, to be approved
// before they are built. Nothing here loads or saves anything.

export const link = (content: ReactNode, current: boolean | string) => (
  <a
    href="#place"
    className={typeof current === "string" ? current : undefined}
    aria-current={current === true ? "page" : undefined}
  >
    {content}
  </a>
);

export const nothing = () => {};

const PLACES = [
  ["Characters", Drama],
  ["Campaigns", Swords],
  ["Systems", LibraryBig],
  ["Account", CircleUser],
] as const;

export function Screen({ at, children }: { at: (typeof PLACES)[number][0]; children: ReactNode }) {
  const places: Place[] = PLACES.map(([name, icon]) => ({ name, icon, current: name === at, link }));
  return (
    <Frame brand={<a href="#home">Sweetroll</a>} places={places}>
      {children}
    </Frame>
  );
}

export const TwoViews = ({ names, at }: { names: readonly string[]; at: string }) => (
  <Views label="Views" items={names.map((name) => ({ name, current: name === at, link }))} />
);

/** Where the last result stands: above the places on a phone, in the side column of a computer. */
export const Tray = ({ children }: { children: ReactNode }) => <div className={styles.tray}>{children}</div>;
