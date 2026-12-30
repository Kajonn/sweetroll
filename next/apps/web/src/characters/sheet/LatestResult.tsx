import type { Roll } from "@sweetroll/contracts";
import { useQuery } from "@tanstack/react-query";
import { useCall } from "../../api/client.ts";
import { Button } from "../../design/Button.tsx";
import { RollResult } from "../../design/Roll.tsx";
import { texts } from "../../i18n/texts.ts";
import { RollCard } from "../../rolls/RollCard.tsx";
import { findAction } from "../../sync/subject.ts";
import { namesOf } from "../names.ts";
import { useTemplates } from "../templates.ts";
import { useSheet } from "./SheetContext.ts";
import styles from "./sheet.module.css";

const t = texts("push", {
  push: "Push",
  again: { one: "{count} die is rolled again.", other: "{count} dice are rolled again." },
  exhausted: "It cannot be pushed more often.",
  successful_roll: "A success cannot be pushed.",
  no_eligible_dice: "No die is left to roll again.",
  source_unavailable: "The action or item of this roll is gone.",
  rules_changed: "The character has other rules since this roll.",
  audience_restricted: "The campaign does not let you push this roll.",
  archived: "Nothing is rolled for an archived character.",
  invalid_snapshot: "This roll cannot be pushed.",
});

/** What an action of this character led to. */
export type Result = {
  readonly title: string;
  readonly actionId: string;
  readonly entryId?: string | undefined;
} & (
  | { readonly roll: Roll; readonly said?: undefined }
  /** What an action says that rolls nothing. */
  | { readonly said: string; readonly roll?: undefined }
);

export function LatestResult({ result, onClose }: { result: Result; onClose: () => void }) {
  const { title, roll, said, actionId, entryId } = result;
  const { play } = useSheet();
  const action = findAction(play.view, actionId, entryId);
  const { data: templates } = useTemplates(play.character, { enabled: entryId !== undefined });
  if (roll === undefined) return <RollResult name={title} total={null} outcome={said} onClose={onClose} />;
  return (
    <RollCard
      roll={roll}
      title={title}
      names={namesOf(play.view, action, templates)}
      actions={roll.push && <Push result={result} roll={roll} />}
      onClose={onClose}
    />
  );
}

/** Rolls the same dice again, where the rules allow that. */
export function Push({
  result: { actionId, entryId },
  roll,
  onPush = () => {},
}: {
  result: Pick<Result, "actionId" | "entryId">;
  roll: Roll;
  onPush?: () => void;
}) {
  const { characterId, editable, connected, waiting, run, play } = useSheet();
  const call = useCall();
  const { rollId } = roll;
  // Changes of these decide anew whether the dice may be rolled again.
  const { systemVersionId, entries } = play.character;
  const source = entryId === undefined || entries.some((entry) => entry.entryId === entryId);
  const { data } = useQuery({
    queryKey: ["push-options", characterId, rollId, systemVersionId, play.playable, source],
    queryFn: ({ signal }) =>
      call(
        "GET /characters/{characterId}/rolls/{rollId}/push-options",
        { params: { characterId, rollId } },
        { signal },
      ),
  });
  const busy = waiting.some(({ command }) => command.kind === "push" && command.rollId === rollId);
  if (data === undefined || data.reason === "parent_consumed") return null;
  if (!data.canPush) return <span className={styles.nothing}>{reasonText(data.reason)}</span>;
  return (
    <Button
      busy={busy}
      disabled={!editable || !connected}
      title={t("again", { count: data.eligibleDiceIds.length })}
      onClick={() => {
        run({ kind: "push", rollId, actionId, ...(entryId !== undefined && { entryId }) });
        onPush();
      }}
    >
      {t("push")}
    </Button>
  );
}

const REASONS = [
  "exhausted",
  "successful_roll",
  "no_eligible_dice",
  "source_unavailable",
  "rules_changed",
  "audience_restricted",
  "archived",
] as const;
const reasonText = (reason: string | null): string =>
  t(REASONS.find((known) => known === reason) ?? "invalid_snapshot");
