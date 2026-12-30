import type { LucideIcon } from "lucide-react";
import { type ReactNode, useId } from "react";
import { classes } from "./classes.ts";
import styles from "./Surface.module.css";

/** A titled part of a screen. */
export function Section({
  title,
  label,
  before,
  aside,
  children,
}: {
  title: string;
  /** Its name for people who hear the page, when the title stands on the page twice. */
  label?: string;
  /** What stands before the title, such as the way back to a list. */
  before?: ReactNode;
  /** What belongs to the whole section, such as a button that adds to it. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      className={styles.section}
      {...(label === undefined ? { "aria-labelledby": id } : { "aria-label": label })}
    >
      <header>
        {before}
        <h2 id={id}>{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

export type Tone = "info" | "ok" | "warn" | "danger";

/** Something that the person should know. `urgent` is read aloud at once. */
export function Notice({
  tone = "info",
  title,
  icon: Icon,
  urgent = false,
  action,
  children,
}: {
  tone?: Tone;
  title: string;
  icon?: LucideIcon;
  urgent?: boolean;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className={classes(styles.notice, styles[tone])} role={urgent ? "alert" : "status"}>
      {Icon && <Icon size={20} aria-hidden />}
      <div>
        <strong>{title}</strong>
        {children && <div>{children}</div>}
      </div>
      {action && <div className={styles.action}>{action}</div>}
    </div>
  );
}

export function Badge({
  tone = "info",
  icon: Icon,
  children,
}: {
  tone?: Tone;
  icon?: LucideIcon;
  children: ReactNode;
}) {
  return (
    <span className={classes(styles.badge, styles[tone])}>
      {Icon && <Icon size={14} aria-hidden />}
      {children}
    </span>
  );
}

/** What stands where a list would be, and what to do about it. */
export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={styles.empty}>
      <strong>{title}</strong>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

/** Holds the place of something that is being read. */
export function Placeholder({ label, lines = 3 }: { label: string; lines?: number }) {
  return (
    <div className={styles.placeholder} role="status" aria-label={label}>
      {Array.from({ length: lines }, (_, line) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the lines are all the same.
        <span key={line} />
      ))}
    </div>
  );
}

/** A person or character: the picture, or the first letters of the name. */
export function Portrait({
  name,
  src,
  description,
  size = "m",
}: {
  name: string;
  src?: string | undefined;
  /** What the picture shows, to be read out. In a list the name beside it is enough. */
  description?: string | undefined;
  size?: "s" | "m" | "l";
}) {
  const letters = name
    .split(/\s+/)
    .map((word) => word[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const alt = src === undefined ? "" : (description ?? "");
  return (
    <span className={classes(styles.portrait, styles[`portrait-${size}`])} aria-hidden={alt === ""}>
      {src === undefined ? letters : <img src={src} alt={alt} />}
    </span>
  );
}
