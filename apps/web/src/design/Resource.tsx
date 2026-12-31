import { ChevronDown, Minus, Plus } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { formatNumber, texts } from "../i18n/texts.ts";
import { Button, IconButton } from "./Button.tsx";
import { classes } from "./classes.ts";
import { NumberField } from "./Field.tsx";
import { readNumber } from "./numbers.ts";
import styles from "./Resource.module.css";
import { Unseen } from "./Unseen.tsx";

const t = texts("resource", {
  less: "{name}: {step} less",
  more: "{name}: {step} more",
  change: "Change {name}",
  value: "{name}: {current}/{max}. Change",
  amount: "Amount",
  subtract: "Subtract",
  add: "Add",
  set: "Set to this",
  notNumber: "Type a number.",
  maximum: "Maximum",
  saveMaximum: "Save maximum",
  waiting: "Not confirmed yet",
});

export type ResourceProps = {
  name: string;
  current: number;
  min: number;
  max: number;
  step: number;
  /** Changes by an amount that may be negative. */
  onAdjust: (delta: number) => void;
  onSet: (current: number) => void;
  /** Absent when the rules calculate the maximum. */
  onSetMaximum?: ((max: number) => void) | undefined;
  /** The value counts changes that the server has not confirmed. */
  estimated?: boolean;
  readOnly?: boolean;
  /** Takes half a row of a phone, for a list of characters. */
  dense?: boolean;
  /** Further ways to change it, such as by a roll. `done` closes them all. */
  extra?: (done: () => void) => ReactNode;
};

/**
 * One line for one resource: a step down, the value, a step up. The value
 * opens the rarer ways to change it.
 */
export function Resource(props: ResourceProps) {
  const {
    name,
    current,
    min,
    max,
    step,
    onAdjust,
    estimated = false,
    readOnly = false,
    dense = false,
  } = props;
  const [open, setOpen] = useState(false);
  const panel = useId();
  const share = max > min ? Math.min(1, Math.max(0, (current - min) / (max - min))) : 0;
  const value = (
    <span>
      {dense && <small>{name} </small>}
      <span>
        <b>{formatNumber(current)}</b>/{formatNumber(max)}
      </span>
    </span>
  );

  return (
    <div className={classes(styles.resource, dense && styles.dense)}>
      <div className={styles.line}>
        {!dense && (
          <span className={styles.name}>
            {name}
            {estimated && <span className={styles.waiting}>{t("waiting")}</span>}
          </span>
        )}
        {readOnly ? (
          <span className={styles.value}>{value}</span>
        ) : (
          <span className={styles.controls}>
            <IconButton
              look="plain"
              icon={Minus}
              label={t("less", { name, step })}
              disabled={current <= min}
              onClick={() => onAdjust(-step)}
            />
            <button
              type="button"
              className={classes(styles.value, styles.change)}
              aria-expanded={open}
              aria-controls={panel}
              aria-label={dense ? undefined : t("value", { name, current, max })}
              onClick={() => setOpen(!open)}
            >
              {value}
              {dense ? <Unseen>{t("change", { name })}</Unseen> : <ChevronDown size={14} aria-hidden />}
            </button>
            <IconButton
              look="plain"
              icon={Plus}
              label={t("more", { name, step })}
              disabled={current >= max}
              onClick={() => onAdjust(step)}
            />
          </span>
        )}
      </div>
      <span className={styles.bar} aria-hidden>
        <span style={{ inlineSize: `${share * 100}%` }} />
      </span>
      <div id={panel} hidden={!open || readOnly}>
        {open && !readOnly && <MoreWays {...props} done={() => setOpen(false)} />}
      </div>
    </div>
  );
}

function MoreWays({
  onAdjust,
  onSet,
  onSetMaximum,
  max,
  min,
  extra,
  done,
}: ResourceProps & { done: () => void }) {
  const [typed, setTyped] = useState("");
  const [wrong, setWrong] = useState(false);
  const [typedMax, setTypedMax] = useState(String(max));

  const use = (change: (amount: number) => void) => {
    const amount = readNumber(typed);
    if (amount === null) return setWrong(true);
    change(amount);
    done();
  };

  return (
    <div className={styles.panel}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          use((amount) => onAdjust(-amount));
        }}
      >
        <NumberField
          label={t("amount")}
          value={typed}
          negative={min < 0}
          error={wrong ? t("notNumber") : undefined}
          onChange={(event) => {
            setTyped(event.target.value);
            setWrong(false);
          }}
        />
        <div className={styles.ways}>
          <Button submit>{t("subtract")}</Button>
          <Button onClick={() => use(onAdjust)}>{t("add")}</Button>
          <Button onClick={() => use(onSet)}>{t("set")}</Button>
        </div>
      </form>
      {extra?.(done)}
      {onSetMaximum && (
        <form
          className={styles.maximum}
          onSubmit={(event) => {
            event.preventDefault();
            const next = readNumber(typedMax);
            if (next === null) return;
            onSetMaximum(next);
            done();
          }}
        >
          <NumberField
            label={t("maximum")}
            value={typedMax}
            onChange={(event) => setTypedMax(event.target.value)}
          />
          <Button
            submit
            look="quiet"
            disabled={readNumber(typedMax) === null || readNumber(typedMax) === max}
          >
            {t("saveMaximum")}
          </Button>
        </form>
      )}
    </div>
  );
}
