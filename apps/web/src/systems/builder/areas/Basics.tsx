import { LongTextField, SelectField, TextField } from "../../../design/Field.tsx";
import { Section } from "../../../design/Surface.tsx";
import { texts } from "../../../i18n/texts.ts";
import type { SystemDocument } from "../../document/types.ts";
import { useBuilder } from "../BuilderContext.ts";
import { NameField } from "../inputs.tsx";

const t = texts("basics", {
  about: "About the system",
  aboutExtension: "About the extension",
  description: "What it is for",
  descriptionHint: "Read by whoever chooses it for a character.",
  language: "Language of its texts",
  languageHint: "A short code, such as en or sv.",
  madeFor: "Made for version",
  madeForHint:
    "Its formulas can use what this version has. It also works with later versions that still have it.",
  dice: "Usual die",
  look: "Look of the sheets",
  colors: "Colors",
  default: "Green",
  blue: "Blue",
  ochre: "Ochre",
  style: "Letters and corners",
  modern: "Modern",
  classic: "Classic",
});

type Metadata = SystemDocument["metadata"];
type Presentation = NonNullable<Metadata["presentation"]>;

const DICE = ["d4", "d6", "d8", "d10", "d12", "d20", "d100"];

export default function Basics() {
  const { document, extension, edit } = useBuilder();
  const { metadata } = document;
  const { colorPreset = "default", componentStyle = "default" } = metadata.presentation ?? {};
  const set = (change: Partial<Metadata>, about?: string) =>
    edit((document) => ({ ...document, metadata: { ...document.metadata, ...change } }), about);
  const look = (change: Partial<Presentation>) =>
    set({ presentation: { colorPreset, componentStyle, ...change } });
  return (
    <>
      <Section title={t(extension ? "aboutExtension" : "about")}>
        <NameField value={metadata.name} onChange={(name) => set({ name }, "name")} />
        <LongTextField
          label={t("description")}
          hint={t("descriptionHint")}
          value={metadata.description}
          maxLength={2000}
          onChange={(event) => set({ description: event.target.value }, "description")}
        />
        <TextField
          label={t("language")}
          hint={t("languageHint")}
          value={metadata.language}
          maxLength={35}
          autoCapitalize="none"
          onChange={(event) => set({ language: event.target.value }, "language")}
        />
        {extension && (
          <SelectField
            label={t("madeFor")}
            hint={t("madeForHint")}
            value={extension.versionId}
            onChange={(event) => extension.makeFor(event.target.value)}
          >
            {extension.versions.map(({ versionId, semanticVersion }) => (
              <option key={versionId} value={versionId}>
                {semanticVersion}
              </option>
            ))}
          </SelectField>
        )}
        {!extension && (
          <SelectField
            label={t("dice")}
            value={metadata.defaultDice}
            onChange={(event) => set({ defaultDice: event.target.value })}
          >
            {[...new Set([...DICE, metadata.defaultDice])].map((die) => (
              <option key={die}>{die}</option>
            ))}
          </SelectField>
        )}
      </Section>
      {!extension && (
        <Section title={t("look")}>
          <SelectField
            label={t("colors")}
            value={colorPreset}
            onChange={(event) =>
              look({ colorPreset: event.target.value as NonNullable<Presentation["colorPreset"]> })
            }
          >
            <option value="default">{t("default")}</option>
            <option value="blue">{t("blue")}</option>
            <option value="ochre">{t("ochre")}</option>
          </SelectField>
          <SelectField
            label={t("style")}
            value={componentStyle}
            onChange={(event) =>
              look({ componentStyle: event.target.value as NonNullable<Presentation["componentStyle"]> })
            }
          >
            <option value="default">{t("modern")}</option>
            <option value="classic">{t("classic")}</option>
          </SelectField>
        </Section>
      )}
    </>
  );
}
