// A new version of the app installs next to the running one. It takes over
// when someone goes to another screen, where nothing half-written is lost.

const CHECK_MS = 3_600_000;
/** After this someone may be busy with the screen they went to. */
const STILL_BETWEEN_MS = 500;

export type Updates = {
  /** Keeps the app on this device. Called once the first screen has what it needs. */
  install(): Promise<void>;
  /** Someone went to another screen: the page starts again if a new version is ready. */
  between(): void;
  /** Keeps the page as it is for as long as this says so. Gives back how to stop asking it. */
  hold(busy: () => boolean): () => void;
};

export function createUpdates({
  workers,
  reload,
}: {
  /** Undefined in a browser without them. The app works, as long as there is a network. */
  workers: ServiceWorkerContainer | undefined;
  reload: () => void;
}): Updates {
  let registration: ServiceWorkerRegistration | undefined;
  let checkedAt = 0;
  let movedAt = Number.NEGATIVE_INFINITY;
  /** The new version is in charge, and this page is still of the old one. */
  let outdated = false;
  const holds = new Set<() => boolean>();
  const isHeld = () => [...holds].some((busy) => busy());

  let controlled = workers !== undefined && workers.controller !== null;
  workers?.addEventListener("controllerchange", () => {
    // The first worker of all brings the version that this page has.
    outdated = controlled;
    controlled = true;
    // The browser may take its time, or another tab asked for it: then the next screen has to do.
    if (outdated && performance.now() - movedAt < STILL_BETWEEN_MS && !isHeld()) reload();
  });

  return {
    async install() {
      if (workers === undefined) return;
      try {
        registration = await workers.register("/sw.js");
      } catch {
        return;
      }
      checkedAt = Date.now();
      // An installed app can stay open for weeks.
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "visible" || Date.now() - checkedAt < CHECK_MS) return;
        checkedAt = Date.now();
        registration?.update().catch(() => {});
      });
    },
    hold(busy) {
      holds.add(busy);
      return () => holds.delete(busy);
    },
    between() {
      if (isHeld()) return;
      if (outdated) return reload();
      movedAt = performance.now();
      registration?.waiting?.postMessage("activate");
    },
  };
}

export const updates = createUpdates({
  workers: "serviceWorker" in navigator ? navigator.serviceWorker : undefined,
  reload: () => location.reload(),
});
