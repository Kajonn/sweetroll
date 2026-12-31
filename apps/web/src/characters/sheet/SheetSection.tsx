import type { ViewSectionV1 } from "@sweetroll/rules/documents";
import { Section } from "../../design/Surface.tsx";
import { AddEntry } from "./AddEntry.tsx";
import { Actions } from "./Actions.tsx";
import { EditButton, FieldBlock, FieldText, Tiles } from "./Fields.tsx";
import { type Block, blocksOf } from "./layout.ts";
import { ResourceBlock } from "./ResourceBlock.tsx";
import { Slot } from "./Slot.tsx";
import styles from "./sheet.module.css";
import { Validations } from "./Validations.tsx";

/** A section as its system describes it. */
export function SheetSection({ section }: { section: ViewSectionV1 }) {
  const blocks = blocksOf(section);
  const [only] = blocks;
  if (only === undefined) return null;
  // A section for one thing carries its name and its button.
  if (blocks.length === 1 && only.kind === "slot")
    return (
      <Section title={section.label} aside={<AddEntry slot={only.slot} />}>
        <Slot slot={only.slot} actions={only.actions} />
      </Section>
    );
  if (blocks.length === 1 && only.kind === "field" && only.field.fieldKind !== "boolean")
    return (
      <Section title={section.label} aside={<EditButton field={only.field} />}>
        <FieldText field={only.field} />
        <Validations of={only.field.validations} />
      </Section>
    );
  return (
    <Section title={section.label}>
      {blocks.map((block) => (
        <BlockView key={block.id} block={block} within={section.label} />
      ))}
    </Section>
  );
}

function BlockView({ block, within }: { block: Block; within: string }) {
  switch (block.kind) {
    case "heading": {
      // Under the h2 of the section.
      const Heading = block.level === 2 ? "h3" : "h4";
      return <Heading className={styles.heading}>{block.text}</Heading>;
    }
    case "tiles":
      return <Tiles label={within} fields={block.fields} />;
    case "field":
      return <FieldBlock field={block.field} />;
    case "resource":
      return <ResourceBlock resource={block.resource} />;
    case "actions":
      return <Actions actions={block.actions} />;
    case "rolls":
      return (
        <div className={styles.rolls}>
          {block.pairs.map(({ field, action }) => (
            <div key={field.id} className={styles.rolledValue}>
              <div>
                <Tiles label={within} fields={[field]} />
              </div>
              <div>
                <Actions actions={[action]} />
              </div>
            </div>
          ))}
        </div>
      );
    case "slot":
      return (
        <div>
          <div className={styles.slotHead}>
            <h3>{block.slot.label}</h3>
            <AddEntry slot={block.slot} />
          </div>
          <Slot slot={block.slot} actions={block.actions} />
        </div>
      );
  }
}
