import type { ReactNode } from "react";
import styles from "./Views.module.css";

/**
 * The few views of one thing, such as Play and Manage. Each is a link, so
 * the browser's back button and a bookmark work; the router draws it.
 */
export function Views({
  label,
  items,
}: {
  label: string;
  items: readonly {
    name: string;
    current: boolean;
    link: (name: ReactNode, current: boolean) => ReactNode;
  }[];
}) {
  return (
    <nav className={styles.views} aria-label={label}>
      <ul>
        {items.map(({ name, current, link }) => (
          <li key={name}>{link(name, current)}</li>
        ))}
      </ul>
    </nav>
  );
}
