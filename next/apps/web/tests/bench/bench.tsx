import { useEffect, useState } from "react";
import { Button } from "../../src/design/Button.tsx";
import { SyncStatus } from "../../src/design/SyncStatus.tsx";
import { useSession, useSessionState } from "../../src/session/SessionContext.ts";
import { AccountScope } from "../../src/shell/AccountScope.tsx";
import { start } from "../../src/start.tsx";
import type { SheetCommand } from "../../src/sync/commands.ts";
import { useCharacter } from "../../src/sync/SyncContext.ts";

// A sheet with nothing but its resources and its state, so that the browser
// tests of the sync do not depend on how the real sheet looks.

const characterId = new URLSearchParams(location.search).get("character") ?? "";

function Bench() {
  const session = useSession();
  const state = useSessionState();
  if (state.status !== "signed-in") return <p>{state.status}</p>;
  return (
    <AccountScope key={state.account.id} accountId={state.account.id}>
      <p>{state.trust}</p>
      <Button onClick={() => void session.signOut()}>Sign out</Button>
      <Sheet />
    </AccountScope>
  );
}

function Sheet() {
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
    <main>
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
    </main>
  );
}

start(<Bench />);
