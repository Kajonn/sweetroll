import { type ReactNode, useLayoutEffect, useRef } from "react";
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
  const bar = useRef<HTMLUListElement>(null);
  const now = items.findIndex(({ current }) => current);
  // On a narrow screen the bar is longer than what fits; the current view is in the part that is seen.
  useLayoutEffect(() => {
    const one = bar.current?.children[now];
    if (!bar.current || !(one instanceof HTMLElement)) return;
    bar.current.scrollLeft = one.offsetLeft - (bar.current.clientWidth - one.offsetWidth) / 2;
  }, [now]);
  return (
    <nav className={styles.views} aria-label={label}>
      <ul ref={bar}>
        {items.map(({ name, current, link }) => (
          <li key={name}>{link(name, current)}</li>
        ))}
      </ul>
    </nav>
  );
}
