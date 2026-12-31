import { CheckField } from "../../design/Field.tsx";
import { texts } from "../../i18n/texts.ts";
import { showOnSheet } from "../document/add.ts";
import { hide } from "../document/remove.ts";
import { canShow, isShown, type Thing } from "../document/sheets.ts";
import { useBuilder } from "./BuilderContext.ts";

const t = texts("onSheets", {
  sheet: "Show it on the sheet",
  sheetOf: "Show it on the sheet of {name}",
});

/** On the sheets of which kinds of character something stands. */
export function OnSheets({ thing }: { thing: Thing }) {
  const { document, edit } = useBuilder();
  const { entities } = document;
  return entities.map(({ id, label }) => {
    const shown = isShown(document, thing, id);
    if (!shown && !canShow(document, id, thing)) return null;
    return (
      <CheckField
        key={id}
        label={entities.length === 1 ? t("sheet") : t("sheetOf", { name: label })}
        checked={shown}
        onChange={() =>
          edit((document) => (shown ? hide(document, id, thing) : showOnSheet(document, id, thing)))
        }
      />
    );
  });
}
