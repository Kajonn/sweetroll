import { useMutation } from "@tanstack/react-query";
import { SelectField } from "../design/Field.tsx";
import { Section } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { useAccount, useDeviceSetting, useSession } from "../session/SessionContext.ts";
import { deviceTheme, type Theme } from "../session/theme.ts";
import { Problem } from "../shell/Problem.tsx";

const t = texts("appearance", {
  title: "Appearance",
  account: "Theme",
  accountHint: "For all your devices.",
  device: "Theme on this device",
  follow: "As the device is set",
  same: "As for all devices",
  light: "Light",
  dark: "Dark",
});

export function Appearance() {
  const session = useSession();
  const { preferences } = useAccount();
  const device = useDeviceSetting(deviceTheme);
  const save = useMutation({
    mutationFn: (theme: Theme | "system") => session.changePreferences({ theme }),
  });
  const shown = save.isPending ? save.variables : preferences.theme;
  return (
    <Section title={t("title")}>
      <SelectField
        label={t("account")}
        hint={t("accountHint")}
        value={shown ?? "system"}
        onChange={(event) => save.mutate(event.target.value as Theme | "system")}
      >
        <option value="system">{t("follow")}</option>
        <option value="light">{t("light")}</option>
        <option value="dark">{t("dark")}</option>
      </SelectField>
      <SelectField
        label={t("device")}
        value={device ?? ""}
        onChange={(event) => deviceTheme.write(event.target.value === "" ? null : event.target.value)}
      >
        <option value="">{t("same")}</option>
        <option value="light">{t("light")}</option>
        <option value="dark">{t("dark")}</option>
      </SelectField>
      {save.isError && <Problem error={save.error} />}
    </Section>
  );
}
