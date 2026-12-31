import { useEffect, useState } from "react";
import { useCall } from "../../api/client.ts";
import { useAccount } from "../../session/SessionContext.ts";
import type { CharacterSync } from "../../sync/character-sync.ts";
import { personName } from "../people.ts";
import { Messages } from "./Messages.tsx";
import type { TableEvent } from "./rolls.ts";

const NOTHING: readonly TableEvent[] = [];
const LATEST = 10;
/** Time for the answer to one's own roll to come, and for changes that come together. */
const SOON_MS = 150;

/** What others at the table do, on the sheet of a character that is in a campaign. */
export default function SheetMessages({ campaignId, sync }: { campaignId: string; sync: CharacterSync }) {
  const call = useCall();
  const { id: userId } = useAccount();
  const [events, setEvents] = useState(NOTHING);
  useEffect(() => {
    const stopped = new AbortController();
    const own = new Set<string>();
    const waiting = new Set<string>();
    let soon: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      soon = undefined;
      const isNews = [...waiting].some((id) => !own.has(id));
      waiting.clear();
      if (!isNews) return;
      const input = { params: { campaignId }, query: { limit: LATEST } };
      const options = { signal: stopped.signal };
      // Nobody asked for it, so nobody is told when it does not come.
      const answer = await call("GET /campaigns/{campaignId}/activity", input, options).catch(
        () => undefined,
      );
      if (answer && !stopped.signal.aborted) setEvents(answer.events);
    };
    const ends = [
      sync.onAnswer((_, { roll }) => roll && own.add(roll.rollId)),
      sync.onChange(({ type, id }) => {
        if (type !== "roll" && type !== "content") return;
        waiting.add(id);
        soon ??= setTimeout(() => void read(), SOON_MS);
      }),
    ];
    return () => {
      stopped.abort();
      clearTimeout(soon);
      for (const end of ends) end();
    };
  }, [call, campaignId, sync]);
  return (
    <Messages
      campaignId={campaignId}
      events={events}
      listen={sync.onChange}
      userId={userId}
      nameOf={({ actorName }) => personName(actorName)}
    />
  );
}
