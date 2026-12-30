import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import styles from "./List.module.css";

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
  /** Buttons and marks at the end of the row. They work apart from the row itself. */
  after?: ReactNode;
  children?: ReactNode;
};

/** With `open` the text of the row leads somewhere; the link is drawn by the caller's router. */
export function Row({
  title,
  detail,
  before,
  after,
  children,
  open,
}: RowProps & { open?: (content: ReactNode, className: string) => ReactNode }) {
  const text = (
    <>
      {before}
      <span className={styles.text}>
        <span className={styles.title}>{title}</span>
        {detail && <span className={styles.detail}>{detail}</span>}
      </span>
      {open && <ChevronRight size={18} aria-hidden className={styles.chevron} />}
    </>
  );
  return (
    <li className={styles.row}>
      <div className={styles.line}>
        {open ? open(text, classes(styles.main, styles.open)) : <div className={styles.main}>{text}</div>}
        {after && <div className={styles.after}>{after}</div>}
      </div>
      {children}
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
          <span className={styles.hidden}>{editLabel}</span>
        </button>
      ) : (
        <div className={styles.stat}>{content}</div>
      )}
    </li>
  );
}
