import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../../design/Button.tsx";
import styles from "../builder.module.css";

/** A titled list within an editor, with the button that adds to it. */
export function PartOf({
  title,
  hint,
  add,
  onAdd,
  children,
}: {
  title: string;
  hint?: string;
  add: string;
  /** Without it there is no room for more. */
  onAdd?: (() => void) | false;
  children?: ReactNode;
}) {
  return (
    <div className={styles.part}>
      <header>
        <h3>{title}</h3>
        {onAdd && (
          <Button icon={Plus} onClick={onAdd}>
            {add}
          </Button>
        )}
      </header>
      {hint && <p className={styles.quiet}>{hint}</p>}
      {children}
    </div>
  );
}
