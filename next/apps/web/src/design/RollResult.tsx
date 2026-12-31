import { ChevronDown, X } from "lucide-react";
import { type MouseEvent, type ReactNode, useEffect, useRef } from "react";
import { formatNumber, texts } from "../i18n/texts.ts";
import { IconButton } from "./Button.tsx";
import { classes } from "./classes.ts";
import styles from "./RollResult.module.css";
import { Unseen } from "./Unseen.tsx";

const t = texts("roll", {
  close: "Close the result",
  how: "How it was counted",
  dropped: "{face}, not counted",
  result: "Result of {name}",
});

export type ShownDie = {
  /** What is on the face: a number, or the words of a die of the system's own. */
  face: string;
  /** The die was rolled, but the rule leaves it out. */
  dropped?: boolean;
};

export type ShownCard = { readonly id: string; readonly name: string; readonly text?: string };

/**
 * Closes the result and gives the focus back to what had it when the result
 * came, such as the button of the roll, so that nobody starts again at the top.
 */
function useClosing(onClose: (() => void) | undefined) {
  const section = useRef<HTMLElement>(null);
  const before = useRef<Element>(null);
  useEffect(() => {
    const now = document.activeElement;
    if (now !== document.body && !section.current?.contains(now)) before.current = now;
  });
  const close = (event: MouseEvent) => {
    // Only someone who uses the keyboard has to see where the focus is.
    const preventScroll = event.detail > 0;
    if (before.current instanceof HTMLElement) before.current.focus({ preventScroll });
    onClose?.();
  };
  return { section, close };
}

/** The one place where a result shows, with what can be done with it. */
export function RollResult({
  name,
  total,
  outcome,
  dice = [],
  cards = [],
  summary,
  actions,
  details,
  onClose,
}: {
  name: string;
  /** Null for a result that is no number, such as a card. */
  total: number | null;
  /** The named result, such as "Success". */
  outcome?: string | undefined;
  dice?: readonly ShownDie[];
  cards?: readonly ShownCard[];
  /** What was added to the dice. */
  summary?: ReactNode;
  actions?: ReactNode;
  details?: ReactNode;
  onClose?: () => void;
}) {
  const { section, close } = useClosing(onClose);
  return (
    <section ref={section} className={styles.result} aria-label={t("result", { name })}>
      <div className={styles.head}>
        {total !== null && <strong className={styles.total}>{formatNumber(total)}</strong>}
        <div className={styles.words}>
          <span className={styles.name}>{name}</span>
          {outcome && <span className={styles.outcome}>{outcome}</span>}
        </div>
        {onClose && <IconButton icon={X} label={t("close")} onClick={close} />}
      </div>
      {cards.length > 0 && (
        <ul className={styles.cards}>
          {cards.map(({ id, name, text }) => (
            <li key={id}>
              <b>{name}</b>
              {text && <small>{text}</small>}
            </li>
          ))}
        </ul>
      )}
      {(dice.length > 0 || summary || actions) && (
        <div className={styles.row}>
          {(dice.length > 0 || summary) && (
            <ul className={styles.dice}>
              {dice.map((die, place) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: dice have no other name than their place.
                <li key={place} className={classes(styles.die, die.dropped === true && styles.dropped)}>
                  {die.dropped ? (
                    <>
                      <span aria-hidden>{die.face}</span>
                      <Unseen>{t("dropped", { face: die.face })}</Unseen>
                    </>
                  ) : (
                    die.face
                  )}
                </li>
              ))}
              {summary && <li className={styles.summary}>{summary}</li>}
            </ul>
          )}
          {actions && <div className={styles.actions}>{actions}</div>}
        </div>
      )}
      {details && (
        <details className={styles.details}>
          <summary>
            {t("how")}
            <ChevronDown size={16} aria-hidden />
          </summary>
          {details}
        </details>
      )}
    </section>
  );
}
