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
        <div className={styles.tray}>{result}</div>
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
  const { view } = useSheet().play;
  const fields = view.completionFields ?? [];
  if (!fields.some(({ value }) => isEmpty(value))) return null;
  const blocks = blocksOf({ id: "completion", label: "", elements: fields });
  return (
    <Section title={t("complete")} aside={<ListChecks size={20} aria-hidden />}>
      {blocks.map((block) =>
        block.kind === "tiles" ? (
          <Tiles key={block.id} label={t("complete")} fields={block.fields} />
        ) : (
          block.kind === "field" && <FieldBlock key={block.id} field={block.field} />
        ),
      )}
    </Section>
  );
}
