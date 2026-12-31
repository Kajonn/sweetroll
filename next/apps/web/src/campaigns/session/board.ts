import type { CampaignSession, Change, CharacterPlay } from "@sweetroll/contracts";
import { ApiError, type Call } from "../../api/call.ts";
import type { Answer, Send, SheetCommand } from "../../sync/commands.ts";
import { type CharacterState, type CharacterSync, createCharacterSync } from "../../sync/character-sync.ts";
import { createMemoryStore, NO_LOCKS } from "../../sync/memory-store.ts";
import { withRead } from "../../sync/record.ts";

// The characters of a campaign, each as its sheet shows it. One read brings them
// all; afterwards the server tells which one changed, and only that one is read.
// A change of a character waits for its answer as it does on the sheet.

type Told = CampaignSession["characters"][number];
export type Decks = CampaignSession["decks"];

export type BoardRow = {
  readonly characterId: string;
  readonly play: CharacterPlay;
  readonly state: CharacterState;
  readonly sync: CharacterSync;
};

export type BoardState = {
  /** The oldest first. Undefined until the first answer. */
  readonly rows: readonly BoardRow[] | undefined;
  readonly decks: Decks;
  /** There are more characters than the board shows. */
  readonly cut: boolean;
  /** Why the characters could not be read again. */
  readonly problem: ApiError | undefined;
};

export type Board = {
  get(): BoardState;
  subscribe(listener: () => void): () => void;
  /** Told of each answer to a command, such as the roll of an action. */
  onAnswer(listener: (row: BoardRow, command: SheetCommand, answer: Answer) => void): () => void;
  onChange(change: Change): void;
  /** Reads every character. */
  onBehind(): void;
  /** Sends again what a lost connection kept back. */
  wake(): void;
  stop(): void;
};

const MOST = 2_000;
/** How long a change may still take after the board was closed. */
const LAST_MS = 60_000;

export function createBoard({
  campaignId,
  call,
  send,
  complete,
}: {
  campaignId: string;
  call: Call;
  send?: Send;
  /** Adds what the characters of a campaign have in common. */
  complete: (character: Told, decks: Decks) => CharacterPlay;
}): Board {
  const store = createMemoryStore();
  const syncs = new Map<string, CharacterSync>();
  const rows = new Map<string, BoardRow>();
  const listeners = new Set<() => void>();
  const answerListeners = new Set<Parameters<Board["onAnswer"]>[0]>();
  const stopped = new AbortController();
  let state: BoardState = { rows: undefined, decks: [], cut: false, problem: undefined };
  let order: readonly string[] | undefined;

  let planned = false;
  /** Shows the changes of one moment together, such as all characters after the first read. */
  function publish(change: Partial<BoardState> = {}): void {
    state = { ...state, ...change };
    if (planned) return;
    planned = true;
    queueMicrotask(() => {
      planned = false;
      if (stopped.signal.aborted) return;
      const shown = order?.flatMap((id) => rows.get(id) ?? []);
      // A character that is new here is about to follow.
      if (shown?.length === order?.length) state = { ...state, rows: shown };
      for (const listener of listeners) listener();
    });
  }

  // ---- One character

  function open(characterId: string): void {
    const sync = createCharacterSync({
      characterId,
      call,
      openStore: async () => store,
      locks: NO_LOCKS,
      ...(send && { send }),
    });
    syncs.set(characterId, sync);
    sync.onAnswer((command, answer) => {
      const row = rows.get(characterId);
      if (row) for (const listener of answerListeners) listener(row, command, answer);
    });
    const show = () => {
      const now = sync.get();
      if (now.readOnly === "gone" || (now.play && !isHere(now.play))) return drop(characterId);
      if (now.play === undefined) return;
      rows.set(characterId, { characterId, play: now.play, state: now, sync });
      publish();
    };
    sync.subscribe(show);
  }

  const isHere = ({ character }: CharacterPlay): boolean =>
    character.campaign?.campaignId === campaignId && character.lifecycle === "active";

  function drop(characterId: string): void {
    syncs.get(characterId)?.stop();
    syncs.delete(characterId);
    rows.delete(characterId);
    order = order?.filter((id) => id !== characterId);
    void store.remove(characterId);
    publish();
  }

  // ---- All of them

  let reading = false;
  let readAgain = false;

  async function refresh(): Promise<void> {
    readAgain = reading;
    if (reading || stopped.signal.aborted) return;
    reading = true;
    try {
      do {
        readAgain = false;
        await readAll().catch((error: unknown) => {
          // The network may have come back since this read began, and then another one is wished for.
          if (error instanceof ApiError) publish({ problem: error });
          else if (!stopped.signal.aborted) throw error;
        });
      } while (readAgain && !stopped.signal.aborted);
    } finally {
      reading = false;
    }
  }

  async function readAll(): Promise<void> {
    const readAt = Date.now();
    const told: Told[] = [];
    let decks: Decks = [];
    let cursor: string | null = null;
    do {
      const query = { limit: 100, ...(cursor !== null && { cursor }) };
      const page: CampaignSession = await call(
        "GET /campaigns/{campaignId}/session",
        { params: { campaignId }, query },
        { signal: stopped.signal },
      );
      told.push(...page.characters);
      decks = page.decks;
      cursor = page.nextCursor;
    } while (cursor !== null && told.length < MOST);
    if (stopped.signal.aborted) return;
    order = told.map(({ character }) => character.characterId);
    for (const id of syncs.keys()) if (!order.includes(id)) drop(id);
    for (const one of told) {
      const { characterId } = one.character;
      const play = complete(one, decks);
      store.put(characterId, (before) => withRead(before, play, readAt));
      if (!syncs.has(characterId)) open(characterId);
    }
    publish({ decks, cut: cursor !== null, problem: undefined });
  }

  /** The cards that are left are the same for every character. */
  async function readDecks(): Promise<void> {
    const characterId = order?.[0];
    if (characterId === undefined) return;
    const input = { params: { characterId } };
    try {
      const { decks } = await call("GET /characters/{characterId}/decks", input, { signal: stopped.signal });
      publish({ decks });
    } catch {
      void refresh();
    }
  }

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    onAnswer(listener) {
      answerListeners.add(listener);
      return () => void answerListeners.delete(listener);
    },
    onChange(change) {
      if (change.type === "decks") return void readDecks();
      if (change.type !== "character") return;
      const sync = syncs.get(change.id);
      if (sync) sync.changed(change);
      else void refresh();
    },
    onBehind: () => void refresh(),
    wake() {
      for (const sync of syncs.values()) if (sync.get().waiting.length > 0) sync.wake();
    },
    stop() {
      stopped.abort();
      listeners.clear();
      answerListeners.clear();
      // A change of this very moment is not among the waiting ones yet.
      setTimeout(() => syncs.forEach(stopWhenSent));
    },
  };
}

/** What someone did just before they left the board still happens. */
function stopWhenSent(sync: CharacterSync): void {
  const isDone = () => {
    const { waiting, review } = sync.get();
    return waiting.length === 0 || review !== undefined;
  };
  if (isDone()) {
    sync.stop();
    return;
  }
  const late = setTimeout(() => sync.stop(), LAST_MS);
  sync.subscribe(() => {
    if (!isDone()) return;
    clearTimeout(late);
    sync.stop();
  });
}
