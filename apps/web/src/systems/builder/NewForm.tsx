import { type ReactNode, useState } from "react";
import { Button } from "../../design/Button.tsx";
import { TextField } from "../../design/Field.tsx";
import { texts } from "../../i18n/texts.ts";

const t = texts("newForm", {
  name: "Name",
  needed: "Give it a name.",
  add: "Add",
});

/** Asks what a new thing is called, and whatever else it cannot do without. */
export function NewForm({
  label = t("name"),
  needed = t("needed"),
  longest = 120,
  children,
  onDone,
}: {
  label?: string;
  /** What is said when there is none. */
  needed?: string;
  longest?: number;
  children?: ReactNode;
  onDone: (name: string) => void;
}) {
  const [name, setName] = useState("");
  const [empty, setEmpty] = useState(false);
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() === "") return setEmpty(true);
        onDone(name.trim());
      }}
    >
      <TextField
        label={label}
        value={name}
        maxLength={longest}
        autoComplete="off"
        data-first
        error={empty ? needed : undefined}
        onChange={(event) => {
          setName(event.target.value);
          setEmpty(false);
        }}
      />
      {children}
      <Button look="primary" submit wide>
        {t("add")}
      </Button>
    </form>
  );
}
