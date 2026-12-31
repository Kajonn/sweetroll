import { Dices, type LucideIcon, Settings2 } from "lucide-react";
import type { ReactNode } from "react";
import { texts } from "../i18n/texts.ts";
import { IconButton } from "./Button.tsx";
import styles from "./RollButton.module.css";

const t = texts("rollButton", { options: "Options for {name}" });

/** Rolls at once. `onOptions` opens what can be chosen before the roll. */
export function RollButton({
  name,
  hint,
  icon: Icon = Dices,
  busy = false,
  disabled = false,
  onRoll,
  onOptions,
}: {
  name: string;
  hint?: ReactNode;
  icon?: LucideIcon;
  busy?: boolean;
  disabled?: boolean;
  onRoll: () => void;
  onOptions?: (() => void) | undefined;
}) {
  return (
    <div className={styles.split}>
      <button
        type="button"
        className={styles.roll}
        disabled={disabled}
        aria-busy={busy || undefined}
        onClick={busy ? undefined : onRoll}
      >
        <Icon size={22} aria-hidden />
        <span>
          {name}
          {hint && <small>{hint}</small>}
        </span>
      </button>
      {onOptions && (
        <IconButton icon={Settings2} label={t("options", { name })} disabled={disabled} onClick={onOptions} />
      )}
    </div>
  );
}
