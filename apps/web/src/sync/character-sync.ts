import type { Change, CharacterPlay } from "@sweetroll/contracts";
import { ApiError, type Call } from "../api/call.ts";
import type { SyncState } from "../design/SyncStatus.tsx";
import { type Answer, type Send, type SheetCommand, send as sendPlainly } from "./commands.ts";
import { askForLock, type LockState } from "./lock.ts";
import {
  type CharacterRecord,
  EMPTY,
  inReview,
  isUntouched,
  knownRevision,
  next,
  type Queued,
  shown,
  withAnswer,
  withAttempt,
  withCommand,
  without,
  withRead,
  withRefusal,
  withRetry,
  withThrown,
} from "./record.ts";
import { type Condition, syncState } from "./status.ts";
import type { AccountStore } from "./store.ts";

// One character on this page: what the device keeps of it, what the server
// says, and the commands in between. Nothing is sent before it is stored, and
// nothing leaves the queue before the server answered, so neither a crash nor
// a lost answer loses or repeats a change.

export type ReadOnlyReason =
  /** What is stored has not been read yet. */
  | "starting"
  /** Nothing can be stored, so nothing could be kept safe. */
  | "storage"
  | "unsupported"
  | "elsewhere"
  | "gone";

export type CharacterState = {
  /** The sheet with the changes that wait. */
  readonly play: CharacterPlay | undefined;
  readonly sync: SyncState;
  readonly readOnly: ReadOnlyReason | undefined;
  /** Commands without an answer, the first one first. */
  readonly waiting: readonly Queued[];
  /** The command that a person has to decide about. */
  readonly review: Queued | undefined;
  /** Why the sheet could not be read again. It still shows what it had. */
  readonly problem: ApiError | undefined;
};

export type CharacterSync = {
  get(): CharacterState;
  subscribe(listener: () => void): () => void;
  /** Queues a command. False when this tab cannot edit; nothing happened then. */
  run(command: SheetCommand): Promise<boolean>;
  /** Told of each answer, such as the roll of an action. */
  onAnswer(listener: (command: SheetCommand, answer: Answer) => void): () => void;
  /** Sends a refused command again, on the sheet as it is now. */
  retry(id: string): Promise<void>;
  discard(id: string): Promise<void>;
  /** After storage failed: tries it, and asks for the lock again. */
  editAgain(): Promise<void>;
  /** Something may have changed on the server. */
  refresh(): Promise<void>;
  changed(change: Change): void;
  /** Told of each change, also of what others do at the same table. */
  onChange(listener: (change: Change) => void): () => void;
  /** The network is back, or someone signed in. */
  wake(): void;
  /** Nobody looks at it any more. What was asked for is still sent, if it can be at once. */
  stop(): void;
};

const FIRST_WAIT_MS = 1_000;
const LONGEST_WAIT_MS = 30_000;

/** The characters of this page that nobody looks at any more, but that still send, and what ends that. */
const leaving = new Map<string, () => void>();

export function createCharacterSync({
  characterId,
  call,
  openStore,
  locks,
  isOnline = () => navigator.onLine,
  send = sendPlainly,
}: {
  characterId: string;
  call: Call;
  /** Opens what this device keeps; asked again after a failure. */
  openStore: () => Promise<AccountStore>;
  locks?: LockManager | undefined;
  isOnline?: () => boolean;
  /** Rolls may take a way of their own. */
  send?: Send;
}): CharacterSync {
  let record: CharacterRecord = EMPTY;
  let store: AccountStore | undefined;
  let storage: Condition["storage"] | "opening" = "opening";
  let failedBefore = false;
  let lock: LockState = "asking";
  let letGo = () => {};
  let leaveTabs = () => {};
  let gone = false;
  let signIn: Condition["signIn"] = "ok";
  let sending: Condition["sending"] = "no";
  let problem: ApiError | undefined;
  const stopped = new AbortController();
  /** After it was stopped: nothing more is sent either. */
  let ended = false;

  const listeners = new Set<() => void>();
  const answerListeners = new Set<(command: SheetCommand, answer: Answer) => void>();
  const changeListeners = new Set<(change: Change) => void>();
  let state = summary();

  function readOnly(): ReadOnlyReason | undefined {
    if (gone) return "gone";
    if (storage === "opening") return "starting";
    if (storage !== "ok") return "storage";
    if (lock === "asking") return "starting";
    return lock === "held" ? undefined : lock;
  }

  function summary(): CharacterState {
    const kept = storage === "opening" ? "ok" : storage;
    return {
      play: gone ? undefined : shown(record),
      sync: syncState({ record, gone, storage: kept, signIn, sending }),
      readOnly: readOnly(),
      waiting: record.queue.filter(({ done }) => done === undefined),
      review: inReview(record),
      problem,
    };
  }

  function publish(): void {
    if (stopped.signal.aborted) return;
    state = summary();
    for (const listener of listeners) listener();
  }

  // ---- What this device keeps

  /**
   * Changes the record. Without storage the page still shows what it reads,
   * and a command that is under way still ends as it should.
   */
  async function save(change: (record: CharacterRecord) => CharacterRecord): Promise<void> {
    await opening;
    if (store !== undefined && storage === "ok") {
      try {
        record = await store.update(characterId, change);
        return;
      } catch {
        failStorage();
      }
    }
    record = change(record);
  }

  function failStorage(): void {
    storage = "failed";
    failedBefore = true;
    // Another tab or browser window may have more luck.
    letGo();
    lock = "asking";
  }

  async function open(): Promise<void> {
    const { play, readAt } = record;
    try {
      store = await openStore();
      // Reading alone would not tell whether anything can be written.
      record = await store.update(characterId, (before) => ({
        ...(play ? withRead(before, play, readAt) : before),
      }));
      storage = "ok";
    } catch {
      storage = failedBefore ? "failed" : "none";
      publish();
      return;
    }
    if (stopped.signal.aborted) return;
    leaveTabs();
    leaveTabs = store.subscribe((id) => {
      if (id === characterId) void readStored();
    });
    // This one goes on with what the last one of this page did not send.
    leaving.get(characterId)?.();
    letGo = askForLock(
      `sweetroll.character.${characterId}`,
      (now) => {
        lock = now;
        // The tab that had it may have changed the queue until the end.
        if (now === "held") void readStored().then(work);
        else publish();
      },
      ...(locks === undefined ? [] : ([locks] as const)),
    );
    publish();
  }

  /** Another tab changed what is stored. */
  async function readStored(): Promise<void> {
    if (store === undefined || storage !== "ok") return;
    try {
      const kept = await store.update(characterId);
      if (kept === EMPTY && record.play) return void refresh();
      record = kept;
    } catch {
      failStorage();
    }
    publish();
  }

  async function forget(): Promise<void> {
    gone = true;
    record = EMPTY;
    letGo();
    await store?.remove(characterId).catch(() => {});
    publish();
  }

  // ---- What the server says

  let reading: Promise<void> | undefined;
  let readAgain = false;

  /**
   * Reads the sheet. While one read is under way, any number of wishes make one
   * more, also after it failed: the network may have come back meanwhile.
   */
  function refresh(): Promise<void> {
    if (gone || stopped.signal.aborted) return Promise.resolve();
    if (reading) {
      readAgain = true;
      return reading;
    }
    reading = (async () => {
      do {
        readAgain = false;
        await read();
      } while (readAgain && !gone);
    })().finally(() => {
      reading = undefined;
    });
    return reading;
  }

  async function read(): Promise<void> {
    const readAt = Date.now();
    try {
      const play = await call(
        "GET /characters/{characterId}/play",
        { params: { characterId } },
        { signal: stopped.signal },
      );
      // The answer came too late: this page may no longer keep it.
      if (gone || stopped.signal.aborted) return;
      await save((before) => withRead(before, play, readAt));
      problem = undefined;
      signIn = "ok";
    } catch (error) {
      if (!(error instanceof ApiError)) {
        if (stopped.signal.aborted) return;
        throw error;
      }
      if (error.status === 404) return forget();
      if (error.status === 401) signIn = "expired";
      problem = error;
    }
    publish();
    work();
  }

  // ---- The queue

  let working = false;
  /** The last command that was asked for, on its way into the queue, and the queue on its way to the server. */
  let asked: Promise<unknown> = Promise.resolve();
  let sent: Promise<unknown> = Promise.resolve();
  /** The server told of something while commands were being sent. */
  let missed = false;
  let failures = 0;
  let later: ReturnType<typeof setTimeout> | undefined;

  function work(): void {
    if (working || readOnly() !== undefined || signIn === "expired" || later !== undefined) return;
    working = true;
    sent = drain();
  }

  /** Sends what waits, one by one. */
  async function drain(): Promise<void> {
    let answered = false;
    while (readOnly() === undefined && !ended && isOnline()) {
      const queued = next(record);
      if (queued === undefined || knownRevision(record) === undefined) break;
      await save((before) => withAttempt(before, queued.id));
      const attempt = record.queue.find(({ id }) => id === queued.id);
      if (attempt?.expectedRevision === undefined || readOnly() !== undefined) break;
      if (sending === "no") sending = "now";
      publish();
      if (!(await deliver(attempt, attempt.expectedRevision))) break;
      answered = true;
    }
    if (sending === "now") sending = "no";
    working = false;
    publish();
    // What the rules compute from the changes comes from the server.
    if (answered || missed) void refresh();
    missed = false;
  }

  /** Whether the next command may follow. */
  async function deliver(attempt: Queued, expectedRevision: number): Promise<boolean> {
    const { id, key, command, thrown } = attempt;
    try {
      const answer = await send({
        call,
        characterId,
        command,
        meta: { expectedRevision, idempotencyKey: key },
        play: record.play,
        thrown,
        keep: (thrown) => save((before) => withThrown(before, id, thrown)),
        left: stopped.signal,
      });
      failures = 0;
      sending = "now";
      await save((before) => withAnswer(before, id, answer.revision));
      publish();
      for (const listener of answerListeners) listener(command, answer);
      return true;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.status === 401) {
        // Whoever signs in again sends it again, with the same key.
        signIn = "expired";
        sending = "no";
      } else if (error.passing) {
        sending = "unknown";
        tryLater(error);
      } else {
        sending = "no";
        const changed = error.code === "conflict" && latestRevision(error) !== undefined;
        const refusal = { reason: changed ? "changed" : "rejected", message: error.message } as const;
        // The read tells whether the character itself is gone, and shows what it was changed to.
        await refresh();
        if (gone) return false;
        if (changed && isUntouched(record, attempt)) {
          await save((before) => withRetry(before, id, crypto.randomUUID()));
          return true;
        }
        await save((before) => withRefusal(before, id, refusal));
      }
      return false;
    }
  }

  function tryLater(error: ApiError): void {
    const wait = Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** failures);
    failures += 1;
    later = setTimeout(
      () => {
        later = undefined;
        work();
      },
      error.retryAfterMs ?? wait * (0.5 + Math.random() / 2),
    );
  }

  function wake(): void {
    clearTimeout(later);
    later = undefined;
    failures = 0;
    if (signIn === "expired") signIn = "ok";
    // A command goes first, for the read after it to have its effect.
    if (next(record) !== undefined && readOnly() === undefined) work();
    else void refresh();
  }

  let opening = open();

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async run(command) {
      if (readOnly() !== undefined || record.play === undefined) return false;
      const ids = { id: crypto.randomUUID(), key: crypto.randomUUID(), queuedAt: Date.now() };
      asked = save((before) => withCommand(before, command, ids));
      await asked;
      if (storage !== "ok") {
        // It could get lost, so it did not happen.
        record = without(record, ids.id);
        publish();
        return false;
      }
      publish();
      work();
      return true;
    },
    onAnswer(listener) {
      answerListeners.add(listener);
      return () => answerListeners.delete(listener);
    },
    async retry(id) {
      if (readOnly() !== undefined) return;
      await save((before) => withRetry(before, id, crypto.randomUUID()));
      publish();
      work();
    },
    async discard(id) {
      if (readOnly() !== undefined) return;
      await save((before) => without(before, id));
      publish();
      work();
    },
    async editAgain() {
      if (storage === "ok" || storage === "opening") return;
      storage = "opening";
      opening = open();
      await opening;
      void refresh();
    },
    refresh,
    changed(change) {
      const { type, revision, characterId: roller = characterId } = change;
      for (const listener of changeListeners) listener(change);
      // What others do at the table leaves this sheet as it is.
      if (type === "content" || roller !== characterId) return;
      const have = record.play?.character.revision ?? -1;
      if (type === "character" && revision !== null && revision <= have) return;
      // Most likely it tells of the command that is being sent, and a read follows that one.
      if (working) missed = true;
      else void refresh();
    },
    onChange(listener) {
      changeListeners.add(listener);
      return () => changeListeners.delete(listener);
    },
    wake,
    stop() {
      if (stopped.signal.aborted) return;
      stopped.abort();
      clearTimeout(later);
      leaveTabs();
      listeners.clear();
      answerListeners.clear();
      changeListeners.clear();
      const end = () => {
        ended = true;
        if (leaving.get(characterId) === end) leaving.delete(characterId);
        letGo();
      };
      leaving.set(characterId, end);
      void asked
        .then(() => {
          work();
          return sent;
        })
        .finally(end);
    },
  };
}

const latestRevision = (error: ApiError): unknown =>
  (error.details as { latestRevision?: unknown } | undefined)?.latestRevision;
