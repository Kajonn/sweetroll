import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Button } from "../../src/design/Button.tsx";
import { SyncStatus } from "../../src/design/SyncStatus.tsx";
import type { SheetCommand } from "../../src/sync/commands.ts";
import { useCharacter } from "../../src/sync/SyncContext.ts";

// A sheet with nothing but its resources and its state, so that the browser
// tests of the sync do not depend on how the real sheet looks. It is a screen of
// the app in builds with SWEETROLL_BENCH, and is in no other.

export default function Bench() {
  const characterId = useLocation()[0].split("/").at(-1) ?? "";
  const character = useCharacter(characterId);
  const sync = character?.[1];
  const [total, setTotal] = useState<number>();
  useEffect(() => sync?.onAnswer((_, answer) => answer.roll && setTotal(answer.roll.total ?? 0)), [sync]);
  if (character === undefined || sync === undefined) return null;
  const [{ play, sync: status, readOnly, review, waiting }] = character;
  const run = (command: SheetCommand) => void sync.run(command);
  const elements = play?.view.sheets.flatMap((sheet) =>
    sheet.sections.flatMap((section) => section.elements),
  );
  return (
    <section aria-label="Bench">
      <SyncStatus state={status} />
      <p>
        {readOnly === undefined ? "Editing" : `Read only: ${readOnly}`}, {waiting.length} waiting, revision{" "}
        {play?.character.revision}
      </p>
      {readOnly === "storage" && <Button onClick={() => void sync.editAgain()}>Try saving again</Button>}
      {elements?.map((element) => {
        if (element.kind === "resource")
          return (
            <p key={element.id}>
              <output aria-label={element.label}>{element.value.current}</output>
              {([-1, 1] as const).map((delta) => (
                <Button
                  key={delta}
                  onClick={() => run({ kind: "adjustResource", resourceId: element.resourceId, delta })}
                >{`${element.label} ${delta}`}</Button>
              ))}
            </p>
          );
        if (element.kind === "action" && element.actionKind === "roll")
          return (
            <Button key={element.id} onClick={() => run({ kind: "act", actionId: element.actionId })}>
              {element.label}
            </Button>
          );
        return null;
      })}
      {total !== undefined && <output aria-label="Total">{total}</output>}
      {review && (
        <section aria-label="Review">
          <p>{review.refused?.reason}</p>
          <Button onClick={() => void sync.retry(review.id)}>Do it anyway</Button>
          <Button onClick={() => void sync.discard(review.id)}>Discard</Button>
        </section>
      )}
    </section>
  );
}
