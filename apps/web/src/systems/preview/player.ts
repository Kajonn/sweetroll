import type { PlayedSample, SampleChange } from "@sweetroll/contracts";
import { ApiError } from "../../api/call.ts";
import { actionTitle } from "../../characters/titles.ts";
import type { Result } from "../../characters/sheet/result.ts";
import type { SheetCommand } from "../../sync/commands.ts";

// A character on the draft that nobody else sees. The server works out its
// sheet and rolls its dice; this page keeps the character, and sends it with
// each thing that is tried on it.

export type Who = { readonly entityId?: string; readonly presetId?: string };
export type PlayerState = {
  readonly played: PlayedSample | undefined;
  readonly who: Who;
  readonly result: Result | undefined;
  /** What can be taken off or put on a resource. */
  readonly rolls: readonly { rollId: string; output: string; total: number }[];
  /** Why the last thing did not work. */
  readonly refusal: ApiError | undefined;
  readonly busy: boolean;
};

type Asked = Who & { readonly sample?: PlayedSample["sample"]; readonly change?: SampleChange };
export type Ask = (body: Asked) => Promise<PlayedSample>;

const MOST_ROLLS = 5;

export class SamplePlayer {
  readonly #ask: Ask;
  readonly #listeners = new Set<() => void>();
  #state: PlayerState = {
    played: undefined,
    who: {},
    result: undefined,
    rolls: [],
    refusal: undefined,
    busy: false,
  };
  /** One thing after the other, since each needs the character that the one before left. */
  #last: Promise<void> = Promise.resolve();
  #shown: number | undefined;

  constructor(ask: Ask) {
    this.#ask = ask;
  }

  static readonly #all = new WeakMap<Ask, SamplePlayer>();

  /** The one for an opened draft, which stays as it is when the preview is closed and opened again. */
  static for(ask: Ask): SamplePlayer {
    const player = SamplePlayer.#all.get(ask) ?? new SamplePlayer(ask);
    SamplePlayer.#all.set(ask, player);
    return player;
  }

  readonly get = (): PlayerState => this.#state;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Shows the same character by another state of the draft. */
  follow(revision: number): void {
    if (this.#shown === revision) return;
    this.#shown = revision;
    this.#next(async () => {
      await this.#play();
    });
  }

  /** Asks once more for the sheet as it is, after it could not be had. */
  retry(): void {
    this.#next(async () => {
      await this.#play();
    });
  }

  /** Starts with a new character. */
  start(wanted?: Who): void {
    this.#next(async () => {
      const who = wanted ?? this.#state.who;
      this.#update({ who, result: undefined, rolls: [] });
      await this.#play({ fresh: true });
    });
  }

  run(command: SheetCommand): void {
    this.#next(async () => {
      const change = this.#changeOf(command);
      if (change === undefined) return;
      const played = await this.#play({ change });
      if (played && (command.kind === "act" || command.kind === "push")) this.#show(played, command);
    });
  }

  closeResult(): void {
    this.#update({ result: undefined });
  }

  #next(task: () => Promise<void>): void {
    // What went wrong with one thing does not keep the next one from being tried.
    this.#last = this.#last.then(task, task);
  }

  async #play({ change, fresh }: { change?: SampleChange; fresh?: boolean } = {}) {
    const { who, played } = this.#state;
    this.#update({ busy: true });
    try {
      const answer = await this.#ask({
        ...who,
        ...(played && !fresh && { sample: played.sample }),
        ...(change && { change }),
      });
      // The kind of character that was tried is gone from the draft, or was changed too much.
      const other = answer.fresh ? { result: undefined, rolls: [] } : {};
      this.#update({ played: answer, refusal: undefined, busy: false, ...other });
      return answer;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      this.#update({ refusal: error, busy: false });
      return undefined;
    }
  }

  #changeOf(command: SheetCommand): SampleChange | undefined {
    const { played, result } = this.#state;
    switch (command.kind) {
      case "addEntry": {
        const { label: _, ...entry } = command;
        return entry;
      }
      case "applyRoll": {
        const { resourceId, total, direction } = command;
        return { kind: "adjustResource", resourceId, delta: direction === "add" ? total : -total };
      }
      case "push": {
        if (!played?.push || !result?.roll) return undefined;
        const { rollId: _, ...parent } = result.roll;
        return { kind: "push", parent, context: played.push.context };
      }
      default:
        return command as SampleChange;
    }
  }

  #show(
    { view, roll, nominal }: PlayedSample,
    { actionId, entryId }: { actionId: string; entryId?: string | undefined },
  ): void {
    const title = actionTitle(view, actionId, entryId) ?? roll?.output ?? "";
    const of = { title, actionId, entryId };
    if (roll) {
      const { rollId, output, total } = roll;
      const rolls = [{ rollId, output, total }, ...this.#state.rolls].slice(0, MOST_ROLLS);
      this.#update({ result: { ...of, roll }, rolls });
    } else if (nominal) this.#update({ result: { ...of, said: nominal.output } });
  }

  #update(change: Partial<PlayerState>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }
}
