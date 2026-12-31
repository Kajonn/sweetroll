import { useCallback } from "react";
import { useCampaign } from "../CampaignContext.ts";
import type { Listener } from "../data.ts";
import { nameIn } from "../people.ts";
import { Messages } from "./Messages.tsx";
import type { TableEvent } from "./rolls.ts";

const nothing = () => {};

/** What others at the table do, on a screen of the campaign. */
export default function LiveMessages({ events }: { events: readonly TableEvent[] }) {
  const { campaignId, listen, overview } = useCampaign();
  const hear = useCallback(
    (onChange: Listener["onChange"]) => listen({ onChange, onBehind: nothing }),
    [listen],
  );
  return (
    <Messages
      campaignId={campaignId}
      events={events}
      listen={hear}
      userId={overview.you.userId}
      nameOf={({ actorId }) => nameIn(overview, actorId)}
    />
  );
}
