import type { ChangeType } from "@sweetroll/contracts";
import type { PoolClient } from "pg";

// What a command tells the open event streams: which thing changed, and who
// may hear of it. That something exists can already be a secret, so nothing is
// announced without saying to whom.

/** Everyone who listens there, or the GMs or not, and people by their user ID. */
export type Audience = "everyone" | { readonly gms: boolean; readonly people: readonly string[] };

/** Where a change is announced: to who watches a campaign, or a character. */
export type Topic = `campaign:${string}` | `character:${string}`;

export type Announcement = {
  readonly topic: Topic;
  readonly type: ChangeType;
  readonly id: string;
  readonly revision?: number;
  /** Whose roll it is. */
  readonly characterId?: string;
  readonly to: Audience;
  /** Someone may now see something else, or nothing: who listens there is checked again. */
  readonly access?: true;
};

export const GMS: Audience = { gms: true, people: [] };

/** Who is in one of these audiences. */
export function anyOf(...audiences: readonly Audience[]): Audience {
  const named = audiences.filter((audience) => audience !== "everyone");
  if (named.length < audiences.length) return "everyone";
  return {
    gms: named.some(({ gms }) => gms),
    people: [...new Set(named.flatMap(({ people }) => people))],
  };
}

export const isIn = (
  audience: Audience,
  { userId, gm }: { readonly userId: string; readonly gm: boolean },
): boolean => audience === "everyone" || (audience.gms && gm) || audience.people.includes(userId);

/** The PostgreSQL channel that carries announcements to every process. */
export const CHANGE_CHANNEL = "sweetroll_changes";

/** A notification holds less than 8,000 bytes, and a user ID takes 39. */
const MAX_NAMED = 150;

function inParts(announcement: Announcement): Announcement[] {
  const { to } = announcement;
  if (to === "everyone" || to.people.length <= MAX_NAMED) return [announcement];
  const parts = Math.ceil(to.people.length / MAX_NAMED);
  return Array.from({ length: parts }, (_, index) => ({
    ...announcement,
    to: { gms: to.gms, people: to.people.slice(index * MAX_NAMED, (index + 1) * MAX_NAMED) },
  }));
}

/** Announcements that nobody can hear are left out, and the same one is sent once. */
export const messagesOf = (announcements: readonly Announcement[]): string[] => [
  ...new Set(
    announcements
      .filter(({ to }) => to === "everyone" || to.gms || to.people.length > 0)
      .flatMap(inParts)
      .map((part) => JSON.stringify(part)),
  ),
];

/**
 * Queues the announcements. PostgreSQL delivers them only when the transaction
 * commits, so nobody hears of a change that they cannot read yet, and a
 * command that is rolled back tells nothing.
 */
export async function announce(tx: PoolClient, announcements: readonly Announcement[]): Promise<void> {
  const messages = messagesOf(announcements);
  if (messages.length === 0) return;
  await tx.query("SELECT pg_notify($1, message) FROM unnest($2::text[]) AS message", [
    CHANGE_CHANNEL,
    messages,
  ]);
}
