import { type LucideIcon, X } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef } from "react";
import { texts } from "../i18n/texts.ts";
import { IconButton } from "./Button.tsx";
import { classes } from "./classes.ts";
import styles from "./Overlay.module.css";

const t = texts("overlay", { close: "Close" });

/**
 * Asks for something before the person goes on. It rises from the bottom of a
 * phone and stands in the middle of a larger screen. The browser keeps the
 * focus inside and gives it back. The title has it first, or `data-first`.
 */
export function Dialog({
  title,
  open,
  onClose,
  actions,
  children,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  // biome-ignore lint/correctness/useExhaustiveDependencies: with another title it asks for something else.
  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    if (!open) return element.close();
    const opens = !element.open;
    if (opens) element.showModal();
    // What had the focus is gone when the dialog went on to its next question.
    if (opens || !element.contains(document.activeElement)) firstOf(element)?.focus();
  }, [open, title]);

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes a dialog by itself.
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={heading}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      {open && (
        <div className={styles.inside}>
          <header>
            <h2 id={heading} tabIndex={-1}>
              {title}
            </h2>
            <IconButton icon={X} label={t("close")} onClick={() => dialog.current?.close()} />
          </header>
          <div className={styles.body}>{children}</div>
          {actions && <footer>{actions}</footer>}
        </div>
      )}
    </dialog>
  );
}

/** The title is read first, and no keyboard covers the rest of a phone, unless typing is what it is for. */
const firstOf = (dialog: HTMLElement): HTMLElement | null =>
  dialog.querySelector<HTMLElement>("[data-first]") ?? dialog.querySelector("h2");

export type MenuItem = {
  label: string;
  icon?: LucideIcon;
  danger?: boolean;
  onSelect: () => void;
};

/** A button that opens a short list of the less common things to do. */
export function Menu({
  label,
  icon,
  items,
}: {
  label: string;
  icon: LucideIcon;
  items: readonly MenuItem[];
}) {
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  return (
    <>
      <IconButton icon={icon} label={label} popoverTarget={id} aria-haspopup="true" />
      <div
        ref={list}
        id={id}
        popover="auto"
        // A long menu scrolls, and Firefox would stop at it before its first item.
        tabIndex={-1}
        className={styles.menu}
        onBeforeToggle={(event) => {
          const button = event.currentTarget.previousElementSibling;
          if (event.newState === "open" && button !== null) place(event.currentTarget, button);
        }}
      >
        <ul aria-label={label}>
          {items.map(({ label: text, icon: Icon, danger, onSelect }) => (
            <li key={text}>
              <button
                type="button"
                className={classes(styles.item, danger && styles.danger)}
                onClick={() => {
                  list.current?.hidePopover();
                  onSelect();
                }}
              >
                {Icon && <Icon size={18} aria-hidden />}
                {text}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

/** Next to the button, on the sides of it that have the most room. */
function place(menu: HTMLElement, button: Element): void {
  const at = button.getBoundingClientRect();
  const width = document.documentElement.clientWidth;
  const height = window.innerHeight;
  const below = height - at.bottom >= at.top;
  const toTheLeft = at.left + at.width / 2 > width / 2;
  menu.style.right = toTheLeft ? `${Math.max(8, width - at.right)}px` : "auto";
  menu.style.left = toTheLeft ? "auto" : `${Math.max(8, at.left)}px`;
  menu.style.top = below ? `${at.bottom + 4}px` : "auto";
  menu.style.bottom = below ? "auto" : `${height - at.top + 4}px`;
  menu.style.maxHeight = `${(below ? height - at.bottom : at.top) - 12}px`;
}
