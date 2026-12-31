import type { CharacterPlay } from "@sweetroll/contracts";
import { estimate } from "@sweetroll/rules/estimate";
import { changeOf, type SheetCommand, type Thrown } from "./commands.ts";
import { type Subject, subjectOf } from "./subject.ts";

// What this device keeps of a character: the last answer of the server and
// the commands that it does not contain yet. Every change is one of the
// functions here, and the store writes its result as a whole, so a crash or
// another tab never sees half of one.

export type Queued = {
  readonly id: string;
  readonly command: SheetCommand;
  readonly queuedAt: number;
  /** What the sheet showed of the value when the person changed it. */
  readonly seen?: Subject["value"];
  /** All that the command could overwrite, as it was then. */
  readonly state?: string;
  /** Another key makes it another command. */
  readonly key: string;
  /** Set before it is first sent. A repeat has to be the same request. */
  readonly expectedRevision?: number;
  /** How the dice of the roll fell. They are not thrown twice. */
  readonly thrown?: Thrown;
  /** The server did it; the revision that it led to. */
  readonly done?: number;
  /** The server refused it, and a person decides what becomes of it. */
  readonly refused?: Refusal;
};

export type Refusal = {
  /** `changed`: someone else was first. `rejected`: the server does not take this. */
  readonly reason: "changed" | "rejected";
  readonly message: string;
};

export type CharacterRecord = {
  readonly play?: CharacterPlay;
  /** When the server was asked for `play`. */
  readonly readAt: number;
  readonly queue: readonly Queued[];
};

export const EMPTY: CharacterRecord = { readAt: 0, queue: [] };

/** The next command to send. Nothing passes one that a person has to look at. */
export function next(record: CharacterRecord): Queued | undefined {
  const first = record.queue.find((queued) => queued.done === undefined);
  return first?.refused ? undefined : first;
}

export const inReview = (record: CharacterRecord): Queued | undefined =>
  record.queue.find((queued) => queued.refused !== undefined);

/** Commands that the server has not answered. */
export const unsent = (record: CharacterRecord): number =>
  record.queue.filter((queued) => queued.done === undefined).length;

/** The newest revision that the server told this device of. */
export function knownRevision(record: CharacterRecord): number | undefined {
  const revisions = record.queue.flatMap((queued) => queued.done ?? []);
  if (record.play) revisions.push(record.play.character.revision);
  return revisions.length === 0 ? undefined : Math.max(...revisions);
}

/** The sheet with what waits. A refused command is not shown as if it had happened. */
export function shown(record: CharacterRecord): CharacterPlay | undefined {
  const { play, queue } = record;
  if (play === undefined) return undefined;
  const changes = queue.flatMap((queued) => (queued.refused ? [] : (changeOf(queued.command) ?? [])));
  return changes.length === 0 ? play : { ...play, view: estimate(play.view, changes) };
}

/** Takes an answer of the server, unless what is here is newer. */
export function withRead(record: CharacterRecord, play: CharacterPlay, readAt: number): CharacterRecord {
  const { revision } = play.character;
  const have = record.play?.character.revision ?? -1;
  if (revision < have || (revision === have && readAt < record.readAt)) return record;
  const queue = record.queue.filter(({ done }) => done === undefined || done > revision);
  return { play, readAt, queue };
}

export const withCommand = (
  record: CharacterRecord,
  command: SheetCommand,
  ids: { id: string; key: string; queuedAt: number },
): CharacterRecord => {
  const play = shown(record);
  const { value: seen, state } = (play && subjectOf(play.view, command)) ?? {};
  const then = { ...(seen !== undefined && { seen }), ...(state !== undefined && { state }) };
  return { ...record, queue: [...record.queue, { ...ids, command, ...then }] };
};

/**
 * Whether someone else changed only other things of the character since, so that
 * the same command on the sheet as it is now overwrites nothing of theirs.
 */
export function isUntouched({ play }: CharacterRecord, queued: Queued): boolean {
  const { command, state, expectedRevision } = queued;
  if (play === undefined || state === undefined || expectedRevision === undefined) return false;
  return play.character.revision > expectedRevision && subjectOf(play.view, command)?.state === state;
}

export function withAttempt(record: CharacterRecord, id: string): CharacterRecord {
  const expectedRevision = knownRevision(record);
  if (expectedRevision === undefined) return record;
  return change(record, id, (queued) =>
    queued.expectedRevision === undefined ? { ...queued, expectedRevision } : queued,
  );
}

export const withThrown = (record: CharacterRecord, id: string, thrown: Thrown): CharacterRecord =>
  change(record, id, (queued) => ({ ...queued, thrown }));

export const withAnswer = (record: CharacterRecord, id: string, revision: number): CharacterRecord => {
  if (record.play && record.play.character.revision >= revision) return without(record, id);
  return change(record, id, (queued) => ({ ...queued, done: revision }));
};

export const withRefusal = (record: CharacterRecord, id: string, refused: Refusal): CharacterRecord =>
  change(record, id, (queued) => ({ ...queued, refused }));

/** The same wish once more, as a new command on the sheet as it is now. */
export const withRetry = (record: CharacterRecord, id: string, key: string): CharacterRecord =>
  change(record, id, ({ expectedRevision: _, refused: __, thrown: ___, ...queued }) => ({ ...queued, key }));

export const without = (record: CharacterRecord, id: string): CharacterRecord => ({
  ...record,
  queue: record.queue.filter((queued) => queued.id !== id),
});

function change(record: CharacterRecord, id: string, to: (queued: Queued) => Queued): CharacterRecord {
  const queue = record.queue.map((queued) => (queued.id === id ? to(queued) : queued));
  return queue.every((queued, at) => queued === record.queue[at]) ? record : { ...record, queue };
}
