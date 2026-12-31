import type { LucideIcon } from "lucide-react";
import { useId } from "react";
import styles from "./Segments.module.css";

/** One of a few, all of them in sight. The arrow keys go from one to the next. */
export function Segments<Value extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: Value;
  options: readonly { value: Value; name: string; icon?: LucideIcon }[];
  onChange: (value: Value) => void;
}) {
  const group = useId();
  return (
    <fieldset className={styles.segments} aria-label={label}>
      {options.map(({ value: own, name, icon: Icon }) => (
        <label key={own}>
          <input type="radio" name={group} checked={own === value} onChange={() => onChange(own)} />
          {Icon && <Icon size={18} aria-hidden />}
          <span>{name}</span>
        </label>
      ))}
    </fieldset>
  );
}
