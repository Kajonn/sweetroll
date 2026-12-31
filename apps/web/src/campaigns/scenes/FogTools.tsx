import { CloudFog, Eraser, Eye, Undo2 } from "lucide-react";
import { Button } from "../../design/Button.tsx";
import { RangeField } from "../../design/Field.tsx";
import { Group } from "../../design/Frame.tsx";
import { Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import type { FogDraft } from "./fog-draft.ts";

const t = texts("fogTools", {
  title: "Fog",
  help: "Paint an area on the map. Players see nothing of it until you reveal it.",
  painted: "Reveal what you painted, or cover it with fog again.",
  full: "This is as much as goes into one change. Reveal or conceal it, then go on.",
  brush: "Brush",
  reveal: "Reveal",
  conceal: "Conceal",
  undo: "Undo",
  clear: "Clear",
});

/** What to do with what is painted, and how to paint. */
export default function FogTools({
  draft,
  disabled,
  busy,
}: {
  draft: FogDraft;
  disabled: boolean;
  busy: boolean;
}) {
  const nothing = draft.strokes.length === 0;
  return (
    <Section title={t("title")}>
      <Group>
        <Button
          look="primary"
          icon={Eye}
          disabled={disabled || nothing}
          busy={busy}
          onClick={() => draft.send("reveal")}
        >
          {t("reveal")}
        </Button>
        <Button
          icon={CloudFog}
          disabled={disabled || nothing}
          busy={busy}
          onClick={() => draft.send("conceal")}
        >
          {t("conceal")}
        </Button>
      </Group>
      <Group>
        <Button look="quiet" icon={Undo2} disabled={nothing || busy} onClick={draft.undo}>
          {t("undo")}
        </Button>
        <Button look="quiet" icon={Eraser} disabled={nothing || busy} onClick={draft.clear}>
          {t("clear")}
        </Button>
      </Group>
      <p>{t(nothing ? "help" : draft.room > 0 ? "painted" : "full")}</p>
      <RangeField
        label={t("brush")}
        min={2}
        max={30}
        value={draft.reach}
        onChange={(event) => draft.setReach(Number(event.target.value))}
      />
    </Section>
  );
}
