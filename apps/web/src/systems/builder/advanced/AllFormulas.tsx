import { Trash2 } from "lucide-react";
import { useState } from "react";
import { IconButton } from "../../../design/Button.tsx";
import { TextField } from "../../../design/Field.tsx";
import { List, Row } from "../../../design/List.tsx";
import { texts } from "../../../i18n/texts.ts";
import { linkTo } from "../../../shell/links.tsx";
import { without } from "../../document/edit.ts";
import { conditionInWords, rollInWords } from "../../document/roll-words.ts";
import { formulaUses } from "../../document/uses.ts";
import { inWords, nameOfUse } from "../../document/words.ts";
import { useBuilder } from "../BuilderContext.ts";
import { Mark } from "../marks.tsx";
import { placeOfUse } from "../places.ts";

const t = texts("allFormulas", {
  title: "Formulas",
  find: "Find",
  unused: "Nothing uses it: {words}",
  delete: "Delete {name}",
  andMore: "{name} and {count} more",
});

const SAYS = { roll: rollInWords, outcomes: conditionInWords };

/** From here on it is quicker to type a few letters than to look through the list. */
const MANY = 8;

/** Every formula with what it is for, which is also where it is changed. */
export function AllFormulas() {
  const { document, edit, findings, home } = useBuilder();
  const [text, setText] = useState("");
  const uses = formulaUses(document);
  const formulas = document.expressions.map(({ id, source }) => {
    const [use, ...others] = uses.get(id) ?? [];
    if (use === undefined)
      return { id, to: undefined, name: id, words: t("unused", { words: inWords(document, use, source) }) };
    const say = SAYS[use.kind as keyof typeof SAYS] ?? inWords;
    const words = say(document, use, source);
    const { to, about } = placeOfUse(document, use);
    const name = use.kind === "outcomes" || use.kind === "details" ? nameOfUse(document, use) : about;
    const all = others.length > 0 ? t("andMore", { name, count: others.length }) : name;
    return { id, to, name: all, words };
  });
  const wanted = text.trim().toLocaleLowerCase();
  const found = formulas.filter(({ name, words }) => `${name} ${words}`.toLocaleLowerCase().includes(wanted));
  return (
    <>
      {formulas.length > MANY && (
        <TextField
          label={t("find")}
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      )}
      <List label={t("title")}>
        {found.map(({ id, to, name, words }) => (
          <Row
            key={id}
            title={name}
            detail={words}
            mark={<Mark wrong={findings.some(({ expressionId }) => expressionId === id)} />}
            {...(to === undefined
              ? {
                  after: (
                    <IconButton
                      icon={Trash2}
                      label={t("delete", { name })}
                      onClick={() =>
                        edit((document) => ({ ...document, expressions: without(document.expressions, id) }))
                      }
                    />
                  ),
                }
              : { open: linkTo(`${home}/${to}`) })}
          />
        ))}
      </List>
    </>
  );
}
