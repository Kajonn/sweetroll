// A new version of the app installs next to the running one. It takes over
// when someone goes to another screen, where nothing half-written is lost.

const CHECK_MS = 3_600_000;

let registration: ServiceWorkerRegistration | undefined;
let checkedAt = 0;

/** Keeps the app on this device. Called once the first screen has what it needs. */
export async function installWorker(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  try {
    registration = await navigator.serviceWorker.register("/sw.js");
  } catch {
    // The app works without it, as long as there is a network.
    return;
  }
  checkedAt = Date.now();
  // An installed app can stay open for weeks.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || Date.now() - checkedAt < CHECK_MS) return;
    checkedAt = Date.now();
    registration?.update().catch(() => {});
  });
}

/** Between two screens: starts the page again if a new version is ready. */
export function takeUpdate(): void {
  const waiting = registration?.waiting;
  if (!waiting || navigator.serviceWorker.controller === null) return;
  navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
  waiting.postMessage("activate");
}
