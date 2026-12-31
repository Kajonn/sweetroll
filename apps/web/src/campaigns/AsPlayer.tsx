import { type ReactNode, useState } from "react";
import { SelectField } from "../design/Field.tsx";
import { Empty } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { Below } from "./Below.tsx";
import { useCampaign } from "./CampaignContext.ts";
import { namesOfAll } from "./people.ts";

const t = texts("asPlayer", {
  title: "What a player sees",
  player: "Player",
  noPlayers: "There are no players in the campaign yet",
  noPlayersText: "Invite someone, and see here what they can see.",
});

/** Something of the campaign as one of the players sees it, to be sure before more is shown. */
export function AsPlayer({
  to,
  hint,
  children,
}: {
  to: { name: string; path: string };
  hint?: string;
  children: (userId: string) => ReactNode;
}) {
  const { overview } = useCampaign();
  const names = namesOfAll(overview.people);
  const players = overview.people.filter(({ role }) => role === "player");
  const [chosen, setChosen] = useState("");
  const player = players.find(({ userId }) => userId === chosen) ?? players[0];
  return (
    <Below title={t("title")} to={to}>
      {player === undefined ? (
        <Empty title={t("noPlayers")}>{t("noPlayersText")}</Empty>
      ) : (
        <>
          <SelectField
            label={t("player")}
            {...(hint !== undefined && { hint })}
            value={player.userId}
            onChange={(event) => setChosen(event.target.value)}
          >
            {players.map(({ userId }) => (
              <option key={userId} value={userId}>
                {names.get(userId)}
              </option>
            ))}
          </SelectField>
          {children(player.userId)}
        </>
      )}
    </Below>
  );
}
