// Small settings that belong to this browser: they survive a reload, and
// other tabs hear of a change. Where the browser refuses storage they last
// as long as the page.

export type DeviceSetting = {
  read(): string | null;
  write(value: string | null): void;
  /** Told of changes from this tab and from others. */
  subscribe(listener: () => void): () => void;
};

export function deviceSetting(key: string): DeviceSetting {
  const listeners = new Set<() => void>();
  let refused = false;
  let held: string | null = null;

  const read = () => {
    if (refused) return held;
    try {
      return localStorage.getItem(key);
    } catch {
      return held;
    }
  };
  const heard = (event: StorageEvent) => {
    // A null key means that everything was cleared.
    if (event.key === key || event.key === null) for (const listener of listeners) listener();
  };
  return {
    read,
    write(value) {
      if (value === read()) return;
      held = value;
      try {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
        refused = false;
      } catch {
        refused = true;
      }
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      if (listeners.size === 0) window.addEventListener("storage", heard);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) window.removeEventListener("storage", heard);
      };
    },
  };
}
