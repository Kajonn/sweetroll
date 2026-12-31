import { useState } from "react";
import { ApiError } from "../../api/call.ts";
import { Button } from "../../design/Button.tsx";
import { CheckField, Choices } from "../../design/Field.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { texts } from "../../i18n/texts.ts";
import { Problem } from "../../shell/Problem.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { useCampaignChange } from "../change.ts";
import { namesOfAll, roleName } from "../people.ts";
import { type Listed, useFreshCharacter } from "./characters.ts";

const t = texts("whoPlays", {
  title: "Who plays {name}?",
  plays: "Plays it now",
  offer: "Or offer it to",
  offerText: "They take it over themselves when they are ready.",
  brought: "Brought it in, so they keep it",
  offered: "Offered already",
  save: "Save",
  you: "{name} (you)",
});

/** Gives a character to the people who play it, or offers it to them. */
export function WhoPlays({ character, onClose }: { character: Listed | undefined; onClose: () => void }) {
  return (
    <Dialog
      title={character ? t("title", { name: character.name }) : ""}
      open={character !== undefined}
      onClose={onClose}
    >
      {character && <Choose character={character} onClose={onClose} />}
    </Dialog>
  );
}

const sameAs = (one: readonly string[], other: readonly string[]) =>
  one.length === other.length && one.every((userId) => other.includes(userId));

function Choose({ character, onClose }: { character: Listed; onClose: () => void }) {
  const { overview, connected } = useCampaign();
  const { characterId } = character;
  // What someone else changes meanwhile does not move the ticks under a finger.
  const [seen] = useState(character);
  const [players, setPlayers] = useState<readonly string[]>(seen.controllers);
  const [offers, setOffers] = useState<readonly string[]>([]);
  const fresh = useFreshCharacter();
  const assign = useCampaignChange("POST /campaigns/{campaignId}/characters/{characterId}/assign", {
    touches: ["characters"],
    onDone: onClose,
    // The character changes all the time while someone plays it. Who plays it does not.
    renew: async (change) => {
      const now = await fresh(characterId);
      if (now === undefined || !change.body || !sameAs(now.controllers, seen.controllers)) throw changed();
      return { ...change, body: { ...change.body, expectedCharacterRevision: now.revision } };
    },
  });
  const names = namesOfAll(overview.people);
  const nameOf = (userId: string) => {
    const name = names.get(userId) ?? "";
    return userId === overview.you.userId ? t("you", { name }) : name;
  };
  const toggled = (list: readonly string[], userId: string, on: boolean) =>
    on ? [...list, userId] : list.filter((other) => other !== userId);
  const others = overview.people.filter(({ userId, role }) => role === "player" && !players.includes(userId));
  return (
    <>
      <Choices label={t("plays")}>
        {overview.people.map(({ userId, role }) => (
          <CheckField
            key={userId}
            label={nameOf(userId)}
            hint={userId === seen.broughtBy ? t("brought") : roleName(role)}
            checked={players.includes(userId)}
            disabled={userId === seen.broughtBy}
            onChange={(event) => {
              setPlayers(toggled(players, userId, event.target.checked));
              setOffers(offers.filter((other) => other !== userId));
            }}
          />
        ))}
      </Choices>
      {others.length > 0 && (
        <Choices label={t("offer")}>
          <p>{t("offerText")}</p>
          {others.map(({ userId }) => (
            <CheckField
              key={userId}
              label={nameOf(userId)}
              hint={seen.offeredTo.includes(userId) && t("offered")}
              checked={seen.offeredTo.includes(userId) || offers.includes(userId)}
              disabled={seen.offeredTo.includes(userId)}
              onChange={(event) => setOffers(toggled(offers, userId, event.target.checked))}
            />
          ))}
        </Choices>
      )}
      {assign.error && <Problem error={assign.error} />}
      <Button
        look="primary"
        wide
        disabled={!connected || (offers.length === 0 && sameAs(players, seen.controllers))}
        busy={assign.isPending}
        onClick={() =>
          assign.mutate({
            params: { characterId },
            body: {
              controllerUserIds: [...players],
              designateClaimants: [...offers],
              expectedCharacterRevision: character.revision,
            },
          })
        }
      >
        {t("save")}
      </Button>
    </>
  );
}

const changed = () => new ApiError("conflict", "Someone else changed who plays the character.", 409);
