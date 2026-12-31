import { type Announcement, anyOf, type Audience } from "../../kernel/changes.ts";
import type { ActivityEntry, AuditEntry } from "../../kernel/records.ts";
import { audienceOf } from "../../policy/campaigns.ts";
import type { CharacterRecord } from "./records.ts";
import type { RollRecord } from "./roll-records.ts";

/** What is recorded of a change to a character, with its revision after the change. */
export function characterEvent(
  character: Pick<CharacterRecord, "characterId" | "revision" | "placement">,
  kind: string,
  payload: Readonly<Record<string, unknown>> = {},
  more: { readonly rollId?: string; readonly details?: Readonly<Record<string, unknown>> } = {},
): { activity: ActivityEntry[]; audit: AuditEntry[] } {
  const { characterId, revision, placement } = character;
  return {
    activity: [
      {
        kind,
        characterId,
        characterRevision: revision,
        ...(placement !== null && { campaignId: placement.campaignId }),
        ...(more.rollId !== undefined && { rollId: more.rollId }),
        payload,
      },
    ],
    audit: [{ scopeType: "character", scopeId: characterId, kind, details: more.details ?? payload }],
  };
}

type Placed = Pick<CharacterRecord, "characterId" | "ownerId" | "placement"> & {
  /** Without it something else than the sheet changed, such as a picture. */
  readonly revision?: number | undefined;
};

/** Everyone who reads a character that is in a campaign, and who else is to know. */
const readersOf = ({ placement }: Placed, others: readonly string[] = []): Audience => ({
  gms: true,
  people: [...(placement?.controllers ?? []), ...others],
});

const readBy = ({ ownerId, placement }: Placed): string =>
  JSON.stringify([ownerId, placement?.campaignId, placement?.controllers]);

/**
 * A change of a character, for who reads it now and who did until now.
 * `offeredTo` are the members who see its name because they may claim it.
 */
export function characterChanged(
  after: Placed,
  {
    before = after,
    offeredTo = [],
  }: { readonly before?: Placed; readonly offeredTo?: readonly string[] } = {},
): Announcement[] {
  const { characterId: id, revision } = after;
  const change = { type: "character", id, ...(revision !== undefined && { revision }) } as const;
  const access = readBy(before) !== readBy(after);
  const campaigns = new Set([before, after].flatMap(({ placement }) => placement?.campaignId ?? []));
  return [
    { ...change, topic: `character:${id}`, to: "everyone", ...(access && { access: true }) },
    ...[...campaigns].map((campaignId): Announcement => {
      const there = [before, after].filter(({ placement }) => placement?.campaignId === campaignId);
      const to = anyOf(...there.map((character) => readersOf(character, offeredTo)));
      return { ...change, topic: `campaign:${campaignId}`, to };
    }),
  ];
}

/** A new roll, for who sees it: at the table, and on the sheet. */
export function rollMade({
  rollId: id,
  characterId,
  campaignId,
  privateTo,
  result,
}: RollRecord): Announcement[] {
  const to = audienceOf("roll", result.audience, { ownerId: privateTo });
  const roll = { type: "roll", id, characterId, to } as const;
  return [
    { ...roll, topic: `character:${characterId}` },
    ...(campaignId === null ? [] : [{ ...roll, topic: `campaign:${campaignId}` } as const]),
  ];
}

/** Drawn or shuffled cards. The characters of a campaign share its decks. */
export const decksChanged = ({ characterId, placement }: Placed): Announcement[] => {
  const decks = { type: "decks", to: "everyone" } as const;
  return placement === null
    ? [{ ...decks, topic: `character:${characterId}`, id: characterId }]
    : [{ ...decks, topic: `campaign:${placement.campaignId}`, id: placement.campaignId }];
};
