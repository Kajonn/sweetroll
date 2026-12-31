import { useState } from "react";
import { CheckField, SelectField } from "../../design/Field.tsx";
import { texts } from "../../i18n/texts.ts";
import type { FieldKind } from "../document/types.ts";
import { KINDS, kindName } from "./attributes.ts";
import { NewForm } from "./NewForm.tsx";

const t = texts("newAttribute", {
  kind: "Kind",
  onSheet: "Show it on the sheet",
});

/** Asks what a new attribute is called and what it is. The rest has a value that fits most. */
export function NewAttribute({
  onDone,
  ofItem = false,
}: {
  onDone: (wanted: { name: string; kind: FieldKind; shown: boolean }) => void;
  ofItem?: boolean;
}) {
  const [kind, setKind] = useState<FieldKind>("integer");
  const [shown, setShown] = useState(true);
  return (
    <NewForm onDone={(name) => onDone({ name, kind, shown })}>
      <SelectField
        label={t("kind")}
        value={kind}
        onChange={(event) => setKind(event.target.value as FieldKind)}
      >
        {KINDS.map((kind) => (
          <option key={kind} value={kind}>
            {kindName(kind)}
          </option>
        ))}
      </SelectField>
      {!ofItem && (
        <CheckField
          label={t("onSheet")}
          checked={shown}
          onChange={(event) => setShown(event.target.checked)}
        />
      )}
    </NewForm>
  );
}
