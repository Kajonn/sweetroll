import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useChange } from "../../api/change.ts";
import { useCall } from "../../api/client.ts";
import { Button } from "../../design/Button.tsx";
import { List, Row } from "../../design/List.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { Empty, Section } from "../../design/Surface.tsx";
import { formatTime, texts } from "../../i18n/texts.ts";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { useSheet } from "../sheet/SheetContext.ts";
import { type Choice, choicesOf, nameOf } from "./choices.ts";
import { useShown } from "./changes.ts";
import styles from "./manage.module.css";
import { Report } from "./Report.tsx";
import { canMove, useRulesOptions } from "./RulesRows.tsx";

const t = texts("rulesChange", {
  title: "Rules and extensions",
  now: "Now: {rules}",
  fixed: "The rules of this character cannot be changed here",
  offline: "This needs a connection to the server",
  nothing: "There is nothing to change",
  nothingText: "These are the newest rules, and there are no extensions for them.",
  version: "Move to {name} {version}",
  upgrade: "Move {name} to {version}",
  add: "Add {name} {version}",
  remove: "Take out {name}",
  back: "Go back to the rules before",
  published: "Published {when}",
  cancel: "Keep the rules as they are",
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

function titleOf({ what, name, version }: Choice): string {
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

/** Other versions and extensions for the rules of a character, tried before they are taken. */
export function Rules() {
  const sheet = useSheet();
  const { connected, play } = sheet;
  const { data: options, error, refetch } = useRulesOptions();
  const [chosen, setChosen] = useState<Choice>();
  const { systemName } = play.rules;
  if (!canMove(sheet))
    return (
      <Section title={t("title")}>
        <Empty title={t("fixed")} />
      </Section>
    );
  if (options === undefined)
    return (
      <Section title={t("title")}>
        {error && <Problem error={error} onRetry={() => void refetch()} />}
        {!connected && <Empty title={t("offline")} />}
        {connected && !error && <Loading />}
      </Section>
    );
  const choices = choicesOf(options, systemName);
  return (
    <Section title={t("title")}>
      <p>{t("now", { rules: nameOf(options.current, systemName) })}</p>
      {choices.length === 0 && <Empty title={t("nothing")}>{t("nothingText")}</Empty>}
      {choices.length > 0 && (
        <List label={t("title")}>
          {choices.map((choice) => (
            <Row
              key={choice.key}
              title={titleOf(choice)}
              detail={detailOf(choice)}
              open={(content, className) => (
                <button type="button" className={className} onClick={() => setChosen(choice)}>
                  {content}
                </button>
              )}
            />
          ))}
        </List>
      )}
      <Try choice={chosen} onClose={() => setChosen(undefined)} />
    </Section>
  );
}

/** Tries a change on the server, says what it does to the character, and makes it. */
function Try({ choice, onClose }: { choice: Choice | undefined; onClose: () => void }) {
  const { characterId, play, ready } = useSheet();
  const call = useCall();
  const change = useChange("POST /characters/{characterId}/composition", useShown());
  const { revision } = play.character;
  const { data, error, refetch } = useQuery({
    queryKey: ["composition-check", characterId, revision, choice?.target],
    queryFn: ({ signal }) => {
      const target = choice?.target ?? { systemVersionId: "", extensions: [] };
      const input = { params: { characterId }, body: { target } };
      return call("POST /characters/{characterId}/composition-check", input, { signal });
    },
    enabled: choice !== undefined && !change.isPending,
    staleTime: 0,
  });
  const close = () => {
    change.reset();
    onClose();
  };
  const make = () => {
    if (choice === undefined || data === undefined) return;
    const { target } = choice;
    const body = { target, expectedRevision: data.revision };
    change.mutate({ params: { characterId }, body }, { onSuccess: close });
  };
  return (
    <Dialog
      title={choice ? titleOf(choice) : ""}
      open={choice !== undefined}
      onClose={close}
      actions={
        <>
          <Button onClick={close}>{t("cancel")}</Button>
          {choice && data?.report.ok && (
            <Button
              look="primary"
              busy={change.isPending}
              disabled={!ready && !change.isPending}
              onClick={make}
            >
              {t(CONFIRM[choice.what])}
            </Button>
          )}
        </>
      }
    >
      {choice?.version?.releaseNotes && <p className={styles.notes}>{choice.version.releaseNotes}</p>}
      {change.error && <Problem error={change.error} />}
      {error && <Problem error={error} onRetry={() => void refetch()} />}
      {data ? <Report report={data.report} view={play.view} /> : !error && <Loading />}
    </Dialog>
  );
}
