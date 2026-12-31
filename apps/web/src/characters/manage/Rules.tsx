import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useChange } from "../../api/change.ts";
import { useCall } from "../../api/client.ts";
import { ChoiceList, confirmOf, titleOf } from "../../composition/ChoiceList.tsx";
import type { Choice } from "../../composition/choices.ts";
import { Report } from "../../composition/Report.tsx";
import { ReleaseNotes } from "../../composition/ReleaseNotes.tsx";
import { Button } from "../../design/Button.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { Empty, Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { useSheet } from "../sheet/SheetContext.ts";
import { useShown } from "./changes.ts";
import { canMove, useRulesOptions } from "./RulesRows.tsx";

const t = texts("rulesChange", {
  title: "Rules and extensions",
  fixed: "The rules of this character cannot be changed here",
  offline: "This needs a connection to the server",
  cancel: "Keep the rules as they are",
});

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
  return (
    <Section title={t("title")}>
      <ChoiceList options={options} systemName={systemName} onChoose={setChosen} />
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
              {confirmOf(choice)}
            </Button>
          )}
        </>
      }
    >
      <ReleaseNotes of={choice} />
      {change.error && <Problem error={change.error} />}
      {error && <Problem error={error} onRetry={() => void refetch()} />}
      {data ? <Report report={data.report} view={play.view} /> : !error && <Loading />}
    </Dialog>
  );
}
