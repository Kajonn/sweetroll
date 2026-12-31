// Chromium says once per page that the app can be put on the home screen, and
// often before the screen is open that offers it. Other browsers offer it in
// their own menus.

type Offer = Event & { prompt(): Promise<{ outcome: "accepted" | "dismissed" }> };

export function createInstall(target: EventTarget) {
  let offer: Offer | undefined;
  const listeners = new Set<() => void>();
  const change = (next: Offer | undefined) => {
    offer = next;
    for (const listener of listeners) listener();
  };
  return {
    listen(): void {
      target.addEventListener("beforeinstallprompt", (event) => change(event as Offer));
      target.addEventListener("appinstalled", () => change(undefined));
    },
    possible: (): boolean => offer !== undefined,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Asks the person. A browser lets an offer be used once. */
    async ask(): Promise<void> {
      const asked = offer;
      change(undefined);
      await asked?.prompt();
    },
  };
}

export const install = createInstall(window);
