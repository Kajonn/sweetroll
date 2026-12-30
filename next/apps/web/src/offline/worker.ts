// The service worker. It keeps the files of the app, so that the app opens
// without a network and without waiting for one. What people do in the app is
// not its business: it never touches the API, and stores no answer of it.
//
// It is built by tools/offline.ts, which removes the types and puts the two
// constants in front. It imports nothing.

declare const self: ServiceWorkerGlobalScope;
/** Another build has another name. */
declare const BUILD: string;
/** Every file of the app, with the hash of its content. */
declare const FILES: Readonly<Record<string, string>>;

/** Not in the type library yet: https://github.com/WICG/service-worker-static-routing-api */
type Rule = { condition: { urlPattern: string }; source: "network" | { cacheName: string } };
type InstallEvent = ExtendableEvent & { addRoutes(rules: readonly Rule[]): Promise<void> };

const PREFIX = "sweetroll.app.";
const CACHE = PREFIX + BUILD;
const PAGE = "/index.html";
/** Its name changes with its content. */
const isHashed = (path: string) => path.startsWith("/assets/");

self.addEventListener("install", (event) => {
  // Where the browser can do this by itself, it need not start this worker first.
  const { addRoutes } = event as Partial<InstallEvent>;
  const rule = (urlPattern: string, source: Rule["source"]): Rule => ({ condition: { urlPattern }, source });
  const rules = [
    rule("/api/*", "network"),
    rule("/assets/*", { cacheName: CACHE }),
    rule("/icons/*", { cacheName: CACHE }),
  ];
  addRoutes?.call(event, rules).catch(() => {});
  event.waitUntil(keepFiles());
});

/** All or nothing: a file that is missing or of another build ends the installation. */
async function keepFiles(): Promise<void> {
  const cache = await caches.open(CACHE);
  await Promise.all(
    Object.entries(FILES).map(async ([path, integrity]) => {
      const kept = isHashed(path) ? await caches.match(path) : undefined;
      const file = kept ?? (await fetch(path, { integrity, cache: isHashed(path) ? "default" : "no-cache" }));
      if (!file.ok) throw new Error(`${path}: ${file.status}`);
      await cache.put(path, file);
    }),
  );
}

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const old = (await caches.keys()).filter((name) => name.startsWith(PREFIX) && name !== CACHE);
      await Promise.all(old.map((name) => caches.delete(name)));
      // The page that installed the first worker can lose its network too.
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "activate") void self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== "GET" || origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    if (isScreen(pathname)) event.respondWith(answer(PAGE, request));
  } else if (Object.hasOwn(FILES, pathname)) {
    event.respondWith(answer(pathname, request));
  }
});

/** As the server decides it: what is not a file or for a program is a screen of the app. */
const isScreen = (path: string) => !/^\/(api|health|metrics)(\/|$)|\.\w+$/.test(path);

const answer = async (path: string, request: Request) =>
  (await caches.match(path, { cacheName: CACHE })) ?? fetch(request);
