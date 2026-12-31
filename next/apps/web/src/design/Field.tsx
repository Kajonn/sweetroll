import { type ComponentProps, type ReactNode, useId } from "react";
import { classes } from "./classes.ts";
import styles from "./Field.module.css";

type Around = {
  label: string;
  hint?: ReactNode;
  /** What is wrong with the value, in words that say how to correct it. */
  error?: string | undefined;
};

function useDescriptions({ hint, error }: Omit<Around, "label">) {
  const id = useId();
  const described = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ");
  return {
    id,
    control: {
      id,
      "aria-describedby": described === "" ? undefined : described,
      "aria-invalid": error ? true : undefined,
    },
  };
}

function Field({ id, label, hint, error, children }: Around & { id: string; children: ReactNode }) {
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      {children}
      {error && (
        <p id={`${id}-error`} className={styles.error}>
          {error}
        </p>
      )}
      {hint && (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      )}
    </div>
  );
}

export function TextField({ label, hint, error, ...rest }: Around & Omit<ComponentProps<"input">, "id">) {
  const { id, control } = useDescriptions({ hint, error });
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <input type="text" {...rest} {...control} className={styles.control} />
    </Field>
  );
}

export function LongTextField({
  label,
  hint,
  error,
  ...rest
}: Around & Omit<ComponentProps<"textarea">, "id">) {
  const { id, control } = useDescriptions({ hint, error });
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <textarea rows={3} {...rest} {...control} className={styles.control} />
    </Field>
  );
}

/** A number as typed. Phones show a number pad, which has a minus only when `negative` asks for it. */
export function NumberField({
  negative = false,
  ...rest
}: Around & { negative?: boolean } & Omit<ComponentProps<"input">, "id" | "type">) {
  return <TextField inputMode={negative ? "text" : "decimal"} autoComplete="off" {...rest} />;
}

/** A number for which it only matters what it looks like, such as the size of a brush. */
export function RangeField({
  label,
  hint,
  error,
  ...rest
}: Around & Omit<ComponentProps<"input">, "id" | "type">) {
  const { id, control } = useDescriptions({ hint, error });
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <input {...rest} {...control} type="range" className={styles.range} />
    </Field>
  );
}

export function SelectField({
  label,
  hint,
  error,
  children,
  ...rest
}: Around & Omit<ComponentProps<"select">, "id">) {
  const { id, control } = useDescriptions({ hint, error });
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <select {...rest} {...control} className={classes(styles.control, styles.select)}>
        {children}
      </select>
    </Field>
  );
}

/** One thing that is on or off. The whole row is the target. */
export function CheckField({
  label,
  hint,
  switched = false,
  ...rest
}: { label: string; hint?: ReactNode; switched?: boolean } & Omit<ComponentProps<"input">, "id" | "type">) {
  const id = useId();
  return (
    <label className={styles.check} htmlFor={id}>
      <input
        {...rest}
        id={id}
        type="checkbox"
        role={switched ? "switch" : undefined}
        aria-describedby={hint ? `${id}-hint` : undefined}
      />
      <span>
        {label}
        {hint && (
          <span id={`${id}-hint`} className={styles.hint}>
            {hint}
          </span>
        )}
      </span>
    </label>
  );
}

/** Several things of which someone chooses some. */
export function Choices({ label, error, children }: Omit<Around, "hint"> & { children: ReactNode }) {
  const { id, control } = useDescriptions({ error });
  return (
    <fieldset className={styles.choices} aria-describedby={control["aria-describedby"]}>
      <legend>{label}</legend>
      {error && (
        <p id={`${id}-error`} className={styles.error}>
          {error}
        </p>
      )}
      {children}
    </fieldset>
  );
}
