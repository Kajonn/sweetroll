import type { PreferencesPatch } from "@sweetroll/contracts";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { CheckField, TextField } from "../design/Field.tsx";
import { Section } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { useAccount, useSession } from "../session/SessionContext.ts";
import { Problem } from "../shell/Problem.tsx";

const t = texts("dicePreferences", {
  title: "Dice",
  show: "Throw dice in 3D",
  showHint: "The result is the same. Without it, a roll shows only its result.",
  color: "Color of your dice",
});

export function Dice() {
  const session = useSession();
  const { preferences } = useAccount();
  const save = useMutation({
    mutationFn: (change: PreferencesPatch) => session.changePreferences(change),
  });
  const { show3dDice, diceColor } = { ...preferences, ...(save.isPending ? save.variables : {}) };
  // The browser reports every color on the way to the chosen one.
  const [color, setColor] = useState(diceColor);
  return (
    <Section title={t("title")}>
      <CheckField
        label={t("show")}
        hint={t("showHint")}
        switched
        checked={show3dDice}
        onChange={(event) => save.mutate({ show3dDice: event.target.checked })}
      />
      {show3dDice && (
        <TextField
          label={t("color")}
          type="color"
          value={color}
          onChange={(event) => setColor(event.target.value)}
          onBlur={() => color !== diceColor && save.mutate({ diceColor: color })}
        />
      )}
      {save.isError && <Problem error={save.error} />}
    </Section>
  );
}
