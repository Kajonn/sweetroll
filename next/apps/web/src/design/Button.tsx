import type { LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import styles from "./Button.module.css";
import { classes } from "./classes.ts";

type Native = Omit<ComponentProps<"button">, "type" | "children">;

export type ButtonProps = Native & {
  children: ReactNode;
  /** `primary` is the one thing a screen is for; `danger` cannot be undone. */
  look?: "primary" | "plain" | "quiet" | "danger";
  icon?: LucideIcon;
  /** Something is on its way: the button stays in place but does nothing. */
  busy?: boolean;
  submit?: boolean;
  wide?: boolean;
};

export function Button({
  look = "plain",
  icon: Icon,
  busy = false,
  submit = false,
  wide = false,
  className,
  children,
  onClick,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={submit ? "submit" : "button"}
      className={classes(styles.button, styles[look], wide && styles.wide, className)}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      onClick={busy ? (event) => event.preventDefault() : onClick}
    >
      {Icon && <Icon size={20} aria-hidden />}
      <span>{children}</span>
    </button>
  );
}

export type IconButtonProps = Native & {
  /** What it does, for someone who cannot see the picture. */
  label: string;
  icon: LucideIcon;
  look?: "plain" | "quiet";
};

export function IconButton({ label, icon: Icon, look = "quiet", className, ...rest }: IconButtonProps) {
  return (
    <button
      {...rest}
      type="button"
      className={classes(styles.button, styles.icon, styles[look], className)}
      aria-label={label}
      title={label}
    >
      <Icon size={20} aria-hidden />
    </button>
  );
}
