import type { Lifecycle, MemberRole } from "@sweetroll/contracts";
import { hasScope, type Principal } from "../kernel/principal.ts";
import { isGm } from "./campaigns.ts";

// Who may do what with a character. One pure function, used by every route. A
// character that a person may not read does not exist for them; one that they
// may read but not manage is refused with a reason. `playable` is not a right
// but a state its people may know.

export type CharacterFacts = {
  /** Null in a campaign. */
  readonly ownerId: string | null;
  readonly lifecycle: Lifecycle;
  /** The campaign the character is in, as the person who asks stands in it. Null at home. */
  readonly seat: CharacterSeat | null;
};

export type CharacterSeat = {
  readonly campaign: Lifecycle;
  /** Null for who is not, or no longer, a member. */
  readonly role: MemberRole | null;
  /** Whether the character is theirs to play. */
  readonly controls: boolean;
};

export type CharacterRights = {
  /** Read the sheet with its rolls, pictures, decks and activity, and export it. */
  readonly read: boolean;
  /** Play, change and rename. */
  readonly change: boolean;
  /** Archive and recover. */
  readonly manage: boolean;
  /** Copy, hand over, and move to other rules. */
  readonly own: boolean;
};

export function characterRights(
  principal: Principal,
  { ownerId, seat }: Omit<CharacterFacts, "lifecycle">,
): CharacterRights {
  const owner = ownerId === principal.userId;
  const gm = seat !== null && isGm(seat.role);
  const theirs = owner || gm || (seat !== null && seat.role !== null && seat.controls);
  const write = hasScope(principal, "characters:write");
  return {
    read: theirs && hasScope(principal, "characters:read"),
    change: theirs && write,
    manage: (owner || gm) && write,
    own: owner && write,
  };
}

/**
 * An archived character can be read, renamed, handed over and recovered, and
 * nothing else. In an archived campaign every character is only read.
 */
export const playable = ({ lifecycle, seat }: Omit<CharacterFacts, "ownerId">): boolean =>
  lifecycle === "active" && (seat === null || seat.campaign === "active");
