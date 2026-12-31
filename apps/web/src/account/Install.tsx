import { Download } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Button } from "../design/Button.tsx";
import { Section } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { install } from "../offline/install.ts";

const t = texts("install", {
  title: "This device",
  text: "Put Sweetroll on the home screen, to open it like any other app.",
  install: "Install the app",
});

/** Shown only where the browser can do it. */
export function Install() {
  const possible = useSyncExternalStore(install.subscribe, install.possible);
  if (!possible) return null;
  return (
    <Section title={t("title")}>
      <p>{t("text")}</p>
      <Button icon={Download} onClick={() => void install.ask()}>
        {t("install")}
      </Button>
    </Section>
  );
}
