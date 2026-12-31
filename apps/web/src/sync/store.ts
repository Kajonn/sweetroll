import { type CharacterRecord, EMPTY, unsent } from "./record.ts";

// What this device keeps for one account, in a database of its own: the
// characters with their queues, and other reads that screens open with. Signing
// out deletes the database.

export type StoredRead = { readonly value: unknown; readonly readAt: number };

export type AccountStore = {
  /**
   * Changes the record of a character in one transaction and returns what is
   * stored then. Returning the same record writes nothing.
   */
  update(
    characterId: string,
    change?: (record: CharacterRecord) => CharacterRecord,
  ): Promise<CharacterRecord>;
  /** Removes a character that this account may no longer see, with every other read about it. */
  remove(characterId: string): Promise<void>;
  /** How many commands the server has not answered, by the character that they are for. */
  unsent(): Promise<ReadonlyMap<string, number>>;
  read(key: string): Promise<StoredRead | undefined>;
  write(key: string, read: StoredRead | undefined): Promise<void>;
  /** Told of the characters that another tab changed. */
  subscribe(listener: (characterId: string) => void): () => void;
  close(): void;
};

const VERSION = 1;
const CHARACTERS = "characters";
const READS = "reads";
const DELETE_MS = 2_000;

const nameOf = (accountId: string) => `sweetroll.${accountId}`;

/**
 * Fails when this browser cannot store anything, as in some private windows.
 * `onClosed` hears of a store that ends by itself, because another tab signed
 * out or the browser let go of it.
 */
export async function openStore(accountId: string, onClosed = () => {}): Promise<AccountStore> {
  const name = nameOf(accountId);
  const opening = indexedDB.open(name, VERSION);
  opening.onupgradeneeded = () => {
    opening.result.createObjectStore(CHARACTERS);
    opening.result.createObjectStore(READS);
  };
  const database = await finished(opening);
  const tabs = new BroadcastChannel(name);
  // Another tab signs out: let go, or the database stays.
  database.onversionchange = () => {
    close();
    onClosed();
  };
  database.onclose = () => {
    tabs.close();
    onClosed();
  };
  function close() {
    database.close();
    tabs.close();
  }

  /** Runs one request, or a second one that follows from the first, and waits until it is stored. */
  function run<Result>(
    area: string,
    mode: IDBTransactionMode,
    work: (objects: IDBObjectStore, done: (result: Result) => void) => void,
  ): Promise<Result> {
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(area, mode);
      let result: Result;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(transaction.error ?? new DOMException("Aborted", "AbortError"));
      work(transaction.objectStore(area), (value) => {
        result = value;
      });
    });
  }

  return {
    async update(characterId, change) {
      let changed = false;
      const record = await run<CharacterRecord>(
        CHARACTERS,
        change ? "readwrite" : "readonly",
        (objects, done) => {
          const reading: IDBRequest<CharacterRecord | undefined> = objects.get(characterId);
          reading.onsuccess = () => {
            const before = reading.result ?? EMPTY;
            const after = change?.(before) ?? before;
            changed = after !== before;
            if (changed) objects.put(after, characterId);
            done(after);
          };
        },
      );
      if (changed) tabs.postMessage(characterId);
      return record;
    },
    async remove(characterId) {
      await run<void>(CHARACTERS, "readwrite", (objects) => objects.delete(characterId));
      await run<void>(READS, "readwrite", (objects) => {
        const reading = objects.getAllKeys();
        reading.onsuccess = () => {
          for (const key of reading.result) if (String(key).includes(characterId)) objects.delete(key);
        };
      });
      tabs.postMessage(characterId);
    },
    unsent: () =>
      run<Map<string, number>>(CHARACTERS, "readonly", (objects, done) => {
        const found = new Map<string, number>();
        const reading = objects.openCursor();
        reading.onsuccess = () => {
          const at = reading.result;
          if (at === null) return done(found);
          const count = unsent(at.value as CharacterRecord);
          if (count > 0) found.set(String(at.key), count);
          at.continue();
        };
      }),
    read: (key) =>
      run<StoredRead | undefined>(READS, "readonly", (objects, done) => {
        const reading: IDBRequest<StoredRead | undefined> = objects.get(key);
        reading.onsuccess = () => done(reading.result);
      }),
    write: (key, read) =>
      run<void>(READS, "readwrite", (objects) => (read ? objects.put(read, key) : objects.delete(key))),
    subscribe(listener) {
      const heard = ({ data }: MessageEvent<string>) => listener(data);
      tabs.addEventListener("message", heard);
      return () => tabs.removeEventListener("message", heard);
    },
    close,
  };
}

/** The store of an account while its screens are open. Whoever needs it asks for it each time. */
export function createStoreAccess(accountId: string) {
  let opened: Promise<AccountStore> | undefined;
  let ended = false;
  const lose = () => {
    opened = undefined;
  };
  return {
    open(): Promise<AccountStore> {
      // After a sign-out nothing may be written any more.
      if (ended) return Promise.reject(new Error("The account is closed."));
      if (opened === undefined) {
        opened = openStore(accountId, lose);
        opened.catch(lose);
      }
      return opened;
    },
    start() {
      ended = false;
    },
    end() {
      ended = true;
      opened?.then(
        (store) => store.close(),
        () => {},
      );
      lose();
    },
  };
}

/** Removes everything that this device keeps for an account. */
export async function deleteStore(accountId: string): Promise<void> {
  if (!("indexedDB" in globalThis)) return;
  // A tab that does not answer must not keep the others from signing out; the
  // browser deletes the database as soon as that tab is gone.
  const late = new Promise<void>((resolve) => setTimeout(resolve, DELETE_MS));
  await Promise.race([finished(indexedDB.deleteDatabase(nameOf(accountId))), late]);
}

function finished<Result>(request: IDBRequest<Result>): Promise<Result> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
