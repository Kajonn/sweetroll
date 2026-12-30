import type { Lifecycle } from "@sweetroll/contracts";
import { hasScope, type Principal } from "../kernel/principal.ts";

// Who may do what with a character. One pure function, used by every route. A
// right that is false reads as `not_found`, so nobody learns about a character
// they may not see; `playable` is not a right but a state its people may know.

export type CharacterFacts = {
  readonly ownerId: string;
  readonly lifecycle: Lifecycle;
};

export type CharacterRights = {
  /** Read the sheet with its rolls, pictures, decks and activity, and export it. */
  readonly read: boolean;
  /** Play, change, copy, archive and hand over. */
  readonly change: boolean;
};

export function characterRights(principal: Principal, character: CharacterFacts): CharacterRights {
  const owner = character.ownerId === principal.userId;
  return {
    read: owner && hasScope(principal, "characters:read"),
    change: owner && hasScope(principal, "characters:write"),
  };
}

/** An archived character can be read, renamed, handed over and recovered, and nothing else. */
export const playable = (character: CharacterFacts): boolean => character.lifecycle === "active";
