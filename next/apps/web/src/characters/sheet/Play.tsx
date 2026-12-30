import type { ViewValidationV1 } from "@sweetroll/rules/documents";
import { ListChecks } from "lucide-react";
import type { ReactNode } from "react";
import { Columns, Stack } from "../../design/Frame.tsx";
import { Notice, Section } from "../../design/Surface.tsx";
import { useWide } from "../../design/use-wide.ts";
import { isEmpty } from "../../fields/values.ts";
import { texts } from "../../i18n/texts.ts";
import { elementsOf } from "../../sync/subject.ts";
import { FieldBlock, Tiles } from "./Fields.tsx";
import { LatestRolls } from "./LatestRolls.tsx";
import { blocksOf } from "./layout.ts";
import { SheetSection } from "./SheetSection.tsx";
import { useSheet } from "./SheetContext.ts";
import styles from "./sheet.module.css";
import { Validations } from "./Validations.tsx";

const t = texts("play", { complete: "To complete", rules: "The rules say" });

/** What someone needs while they play: the sheet, and the last result where it is always in sight. */
export function Play({ sheetId, result }: { sheetId: string | undefined; result: ReactNode }) {
  const { play } = useSheet();
  const wide = useWide();
  const { sheets } = play.view;
  const sheet = sheets.find(({ id }) => id === sheetId) ?? sheets[0];
  const sections = sheet?.sections.map((section) => <SheetSection key={section.id} section={section} />);
  const main = (
    <>
      <Elsewhere />
      <ToComplete />
      {sections}
    </>
  );
  if (!wide)
    return (
      <>
        <Stack>{main}</Stack>
        <div ref={covers} className={styles.tray}>
          {result}
        </div>
      </>
    );
  return (
    <Columns
      main={main}
      side={
        <>
          <div className={styles.beside}>{result}</div>
          <LatestRolls />
        </>
      }
    />
  );
}

/** Says how much of the screen it lies over, so that nothing gets the focus behind it. */
function covers(tray: HTMLElement | null) {
  if (tray === null) return;
  const { style } = document.documentElement;
  const sizes = new ResizeObserver(() => style.setProperty("--covered", `${tray.offsetHeight}px`));
  sizes.observe(tray);
  return () => {
    sizes.disconnect();
    style.removeProperty("--covered");
  };
}

/** What the rules say about values that this screen does not show. */
function Elsewhere() {
  const { view } = useSheet().play;
  const shown = [...elementsOf(view), ...(view.completionFields ?? [])];
  const said = new Set(
    shown.flatMap((element) => ("validations" in element ? element.validations.map(keyOf) : [])),
  );
  const others = view.validations.filter((validation) => !said.has(keyOf(validation)));
  if (others.length === 0) return null;
  return (
    <Notice tone="warn" title={t("rules")}>
      <Validations of={others} />
    </Notice>
  );
}

const keyOf = ({ validationId, targetDefinitionId }: ViewValidationV1): string =>
  `${validationId} ${targetDefinitionId}`;

/** Values that the rules need and no sheet asks for, as long as one is missing. */
function ToComplete() {
  const fields = useSheet().play.view.completionFields ?? [];
  return fields.some(({ value }) => isEmpty(value)) ? (
    <CompletionFields title={t("complete")} aside={<ListChecks size={20} aria-hidden />} />
  ) : null;
}

export function CompletionFields({ title, aside }: { title: string; aside?: ReactNode }) {
  const elements = useSheet().play.view.completionFields ?? [];
  const blocks = blocksOf({ id: "completion", label: "", elements });
  return (
    <Section title={title} aside={aside}>
      {blocks.map((block) =>
        block.kind === "tiles" ? (
          <Tiles key={block.id} label={title} fields={block.fields} />
        ) : (
          block.kind === "field" && <FieldBlock key={block.id} field={block.field} />
        ),
      )}
    </Section>
  );
}
