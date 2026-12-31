/**
 * Measures how fast the app opens and what it asks the server, at any address,
 * and writes it as JSON:
 *
 *   node tools/baseline/measure.ts --base-url http://127.0.0.1:3000 --out baseline.json
 *
 * tools/baseline/README.md says what the numbers mean.
 */
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { type Browser, chromium } from "playwright-core";

import { API_PATHS, campaignReady, type Prepared, prepare, ROLL_BUTTON, signIn } from "./app.ts";
import { delay, Recorder, setOffline, shownAt, THROTTLED_PHONE, throttle } from "./browser.ts";
import { countByKey, isApiCall, median, scriptSizes, startedBetween, sum } from "./traffic.ts";

const SETTLE = { quietMs: 2000, maxMs: 10_000 } as const;
const SCREEN_TIMEOUT_MS = 60_000;

const { values: args } = parseArgs({
  options: {
    "base-url": { type: "string" },
    runs: { type: "string", default: "3" },
    "idle-seconds": { type: "string", default: "60" },
    chromium: { type: "string" },
    label: { type: "string" },
    out: { type: "string" },
  },
});

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error(`Usage: --base-url <url> [--runs 3] [--out file]`);
  return value;
}
const baseUrl = required(args["base-url"]);
const origin = new URL(baseUrl).origin;
const runs = Number(args.runs);
const idleSeconds = Number(args["idle-seconds"]);

type SheetRun = {
  coldMs: number;
  coldTransferBytes: number;
  scripts: ReturnType<typeof scriptSizes>;
  apiCalls: Record<string, number>;
  warmMs: number;
  offlineMs: number | null;
};

const progress = (message: string) => process.stderr.write(`${new Date().toISOString()} ${message}\n`);

async function measureSheet(browser: Browser, prepared: Prepared): Promise<SheetRun> {
  const context = await browser.newContext({ baseURL: baseUrl, viewport: THROTTLED_PHONE.viewport });
  try {
    await signIn(context, baseUrl, "player");
    const recorder = new Recorder(context);
    const page = await context.newPage();
    const cdp = await throttle(context, page);
    const open = async () => {
      const startedAt = Date.now();
      await page.goto(prepared.sheetPath, { waitUntil: "commit", timeout: SCREEN_TIMEOUT_MS });
      const shown = await page.waitForFunction(shownAt, ROLL_BUTTON, {
        polling: "raf",
        timeout: SCREEN_TIMEOUT_MS,
      });
      return { startedAt, shownAt: Number(await shown.jsonValue()) };
    };

    const cold = await open();
    progress(`cold open ${cold.shownAt - cold.startedAt} ms`);
    const settledAt = await recorder.settle(SETTLE.quietMs, SETTLE.maxMs);
    const firstScreen = startedBetween(recorder.finished, cold.startedAt, cold.shownAt);
    const apiCalls = startedBetween(recorder.started, cold.startedAt, settledAt).filter((r) =>
      isApiCall(r, origin, API_PATHS),
    );
    // A service worker that caches the app has to be in control before a reopen can use it.
    await page
      .waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 10_000 })
      .catch(() => undefined);

    const warm = await open();
    progress(`warm open ${warm.shownAt - warm.startedAt} ms`);
    await recorder.settle(SETTLE.quietMs, SETTLE.maxMs);
    await setOffline(cdp, true);
    const offline = await open().catch(() => undefined);
    progress(
      `offline open ${offline === undefined ? "failed" : `${offline.shownAt - offline.startedAt} ms`}`,
    );
    return {
      coldMs: cold.shownAt - cold.startedAt,
      coldTransferBytes: sum(firstScreen.map((r) => r.transferBytes)),
      scripts: scriptSizes(firstScreen),
      apiCalls: countByKey(apiCalls),
      warmMs: warm.shownAt - warm.startedAt,
      offlineMs: offline === undefined ? null : offline.shownAt - offline.startedAt,
    };
  } finally {
    await context.close();
  }
}

async function measureIdleGm(browser: Browser, prepared: Prepared) {
  const context = await browser.newContext({ baseURL: baseUrl, viewport: { width: 1280, height: 800 } });
  try {
    await signIn(context, baseUrl, "gm");
    const recorder = new Recorder(context);
    const page = await context.newPage();
    await page.goto(prepared.campaignPath, { timeout: SCREEN_TIMEOUT_MS });
    await campaignReady(page, prepared).waitFor({ state: "visible", timeout: SCREEN_TIMEOUT_MS });
    await delay(5000); // Requests of the first load are not idle traffic.
    progress(`idle GM window of ${idleSeconds} s`);
    const from = Date.now();
    await delay(idleSeconds * 1000);
    const requests = startedBetween(recorder.started, from, Date.now()).filter(
      (r) => new URL(r.url).origin === origin,
    );
    return {
      windowSeconds: idleSeconds,
      requests: requests.length,
      requestsPerMinute: Math.round((requests.length * 600) / idleSeconds) / 10,
      byPath: countByKey(requests),
    };
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({
  ...(args.chromium === undefined ? {} : { executablePath: args.chromium }),
});
try {
  const player = await browser.newContext();
  const gm = await browser.newContext();
  await signIn(player, baseUrl, "player");
  await signIn(gm, baseUrl, "gm");
  const prepared = await prepare(player, gm, baseUrl);
  await Promise.all([player.close(), gm.close()]);

  const samples: SheetRun[] = [];
  for (let run = 0; run < runs; run++) samples.push(await measureSheet(browser, prepared));
  const offline = samples.map((s) => s.offlineMs).filter((ms): ms is number => ms !== null);
  const kb = (bytes: number) => Math.round(bytes / 100) / 10; // 1 KB = 1000 bytes
  const result = {
    measuredAt: new Date().toISOString(),
    label: args.label ?? null,
    baseUrl,
    browser: browser.version(),
    profile: THROTTLED_PHONE,
    runs,
    sheetOpen: {
      coldMs: median(samples.map((s) => s.coldMs)),
      coldTransferKB: kb(median(samples.map((s) => s.coldTransferBytes))),
      warmMs: median(samples.map((s) => s.warmMs)),
      offlineMs: offline.length === samples.length ? median(offline) : null,
    },
    firstScreenJavaScript: {
      gzipKB: kb(median(samples.map((s) => sum(s.scripts.map((script) => script.gzipBytes))))),
      transferKB: kb(median(samples.map((s) => sum(s.scripts.map((script) => script.transferBytes))))),
      scripts: samples[0]?.scripts ?? [],
    },
    apiCallsPerSheetOpen: {
      calls: median(samples.map((s) => sum(Object.values(s.apiCalls)))),
      settle: SETTLE,
      byPath: samples[0]?.apiCalls ?? {},
    },
    idleGmCampaignTab: await measureIdleGm(browser, prepared),
    samples: samples.map(({ scripts, ...sample }) => ({
      ...sample,
      scriptGzipBytes: sum(scripts.map((s) => s.gzipBytes)),
    })),
  };
  const json = `${JSON.stringify(result, null, 2)}\n`;
  if (args.out === undefined) process.stdout.write(json);
  else await writeFile(args.out, json);
} finally {
  await browser.close();
}
