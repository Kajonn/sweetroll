import type { CompositionOptions } from "@sweetroll/contracts";
import { List, Row } from "../design/List.tsx";
import { Empty } from "../design/Surface.tsx";
import { formatTime, texts } from "../i18n/texts.ts";
import { type Choice, choicesOf, nameOf } from "./choices.ts";

const t = texts("rulesChoices", {
  title: "Rules and extensions",
  now: "Now: {rules}",
  nothing: "There is nothing to change",
  nothingText: "These are the newest rules, and there are no extensions for them.",
  version: "Move to {name} {version}",
  upgrade: "Move {name} to {version}",
  add: "Add {name} {version}",
  remove: "Take out {name}",
  back: "Go back to the rules before",
  published: "Published {when}",
  confirmVersion: "Move to it",
  confirmUpgrade: "Move to it",
  confirmAdd: "Add it",
  confirmRemove: "Take it out",
  confirmBack: "Go back",
});
const CONFIRM = {
  version: "confirmVersion",
  upgrade: "confirmUpgrade",
  add: "confirmAdd",
  remove: "confirmRemove",
  back: "confirmBack",
} as const;

export const confirmOf = ({ what }: Choice): string => t(CONFIRM[what]);

export function titleOf({ what, name, version }: Choice): string {
  const number = version?.semanticVersion ?? "";
  if (what === "back") return t("back");
  return what === "remove" ? t("remove", { name }) : t(what, { name, version: number });
}

const detailOf = ({ what, name, version }: Choice): string =>
  what === "back"
    ? name
    : version === undefined
      ? ""
      : t("published", { when: formatTime(version.createdAt, { dateStyle: "medium" }) });

/** The rules as they are, and each change of them that someone can try. */
export function ChoiceList({
  options,
  systemName,
  onChoose,
}: {
  options: CompositionOptions;
  systemName: string;
  /** Without it the choices can be read, and not made. */
  onChoose: ((choice: Choice) => void) | undefined;
}) {
  const choices = choicesOf(options, systemName);
  return (
    <>
      <p>{t("now", { rules: nameOf(options.current, systemName) })}</p>
      {choices.length === 0 && <Empty title={t("nothing")}>{t("nothingText")}</Empty>}
      {choices.length > 0 && (
        <List label={t("title")}>
          {choices.map((choice) => (
            <Row
              key={choice.key}
              title={titleOf(choice)}
              detail={detailOf(choice)}
              {...(onChoose && {
                open: (content, className) => (
                  <button type="button" className={className} onClick={() => onChoose(choice)}>
                    {content}
                  </button>
                ),
              })}
            />
          ))}
        </List>
      )}
    </>
  );
}
