import type { LucideIcon } from "lucide-react";
import type { ComponentProps, MouseEvent, ReactNode } from "react";
import styles from "./Button.module.css";
import { classes } from "./classes.ts";

type Native = Omit<ComponentProps<"button">, "type" | "children">;

/** `primary` is the one thing a screen is for; `danger` cannot be undone. */
export type Look = "primary" | "plain" | "quiet" | "danger";

/** For a link that stands where a button would. */
export const buttonLook = (look: Look): string => classes(styles.button, styles[look]);

export const iconButtonLook = (look: "plain" | "quiet"): string =>
  classes(styles.button, styles.icon, styles[look]);

/**
 * How a button is switched off. It keeps its place and the focus, which a
 * browser would take from a button with `disabled`: whoever moves with the
 * keyboard or listens to the screen would be lost, for example when "+" has
 * reached the maximum.
 */
export const pressable = (off: boolean, onClick: Native["onClick"]) => ({
  "aria-disabled": off || undefined,
  onClick: off ? (event: MouseEvent) => event.preventDefault() : onClick,
});

export type ButtonProps = Native & {
  children: ReactNode;
  look?: Look;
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
  disabled = false,
  onClick,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={submit ? "submit" : "button"}
      className={classes(styles.button, styles[look], wide && styles.wide, className)}
      aria-busy={busy || undefined}
      {...pressable(disabled || busy, onClick)}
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

export function IconButton({
  label,
  icon: Icon,
  look = "quiet",
  className,
  disabled = false,
  onClick,
  ...rest
}: IconButtonProps) {
  return (
    <button
      {...rest}
      {...pressable(disabled, onClick)}
      type="button"
      className={classes(iconButtonLook(look), className)}
      aria-label={label}
      title={label}
    >
      <Icon size={20} aria-hidden />
    </button>
  );
}
