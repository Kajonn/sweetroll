import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import styles from "./List.module.css";
import { Unseen } from "./Unseen.tsx";

/** Rows of the same kind of thing. */
export function List({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul className={styles.list} aria-label={label}>
      {children}
    </ul>
  );
}

type RowProps = {
  title: ReactNode;
  detail?: ReactNode;
  before?: ReactNode;
  /** Says something about the row, such as who sees it. */
  mark?: ReactNode;
  /** A button at the end of the row that works apart from the row itself. */
  after?: ReactNode;
  /** What moves the row to another place in its list. */
  handle?: ReactNode;
  children?: ReactNode;
};

/** With `open` the text of the row leads somewhere; the link is drawn by the caller's router. */
export function Row({
  title,
  detail,
  before,
  mark,
  after,
  handle,
  children,
  open,
}: RowProps & { open?: (content: ReactNode, className: string) => ReactNode }) {
  const text = (
    <>
      {before}
      <span className={styles.body}>
        <span className={styles.text}>
          <span className={styles.title}>{title}</span>
          {detail && <span className={styles.detail}>{detail}</span>}
        </span>
        {mark}
      </span>
      {open && !after && <ChevronRight size={18} aria-hidden className={styles.chevron} />}
    </>
  );
  return (
    <li className={styles.row}>
      <div className={styles.line}>
        {handle && <div className={styles.handle}>{handle}</div>}
        {open ? open(text, classes(styles.main, styles.open)) : <div className={styles.main}>{text}</div>}
        {after && <div className={styles.after}>{after}</div>}
      </div>
      {children && <div className={styles.inside}>{children}</div>}
    </li>
  );
}

/** One value with its name, side by side with others of its kind. */
export function Stats({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul className={styles.stats} aria-label={label}>
      {children}
    </ul>
  );
}

export function Stat({
  label,
  value,
  onEdit,
  editLabel,
}: { label: string; value: ReactNode } & (
  | { onEdit: () => void; editLabel: string }
  | { onEdit?: undefined; editLabel?: undefined }
)) {
  const content = (
    <>
      <span className={styles.detail}>{label}</span>
      <span className={styles.value}>{value}</span>
    </>
  );
  return (
    <li>
      {onEdit ? (
        <button type="button" className={classes(styles.stat, styles.editable)} onClick={onEdit}>
          {content}
          <Unseen>{editLabel}</Unseen>
        </button>
      ) : (
        <div className={styles.stat}>{content}</div>
      )}
    </li>
  );
}
