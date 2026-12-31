import { type CharacterRecord, EMPTY } from "./record.ts";
import type { AccountStore, StoredRead } from "./store.ts";

// A store that ends with its page, for screens that show characters of other
// people and work with a connection only. Nothing of it is on the device.

export type MemoryStore = AccountStore & {
  /** Changes the record from outside, as another tab would, and tells of it. */
  put(characterId: string, change: (record: CharacterRecord) => CharacterRecord): void;
};

export function createMemoryStore(): MemoryStore {
  const records = new Map<string, CharacterRecord>();
  const reads = new Map<string, StoredRead>();
  const listeners = new Set<(characterId: string) => void>();
  const update = (characterId: string, change?: (record: CharacterRecord) => CharacterRecord) => {
    const before = records.get(characterId) ?? EMPTY;
    const after = change?.(before) ?? before;
    if (after !== before) records.set(characterId, after);
    return after;
  };
  return {
    update: async (characterId, change) => update(characterId, change),
    put(characterId, change) {
      update(characterId, change);
      for (const listener of listeners) listener(characterId);
    },
    async remove(characterId) {
      records.delete(characterId);
    },
    unsent: async () => new Map(),
    read: async (key) => reads.get(key),
    async write(key, read) {
      if (read) reads.set(key, read);
      else reads.delete(key);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    close: () => listeners.clear(),
  };
}

/** For what only one page has: there is nobody to agree with about who edits it. */
export const NO_LOCKS = {
  request: async (_name: string, _options: unknown, hold: () => Promise<void>) => hold(),
  query: async () => ({}),
} as unknown as LockManager;
