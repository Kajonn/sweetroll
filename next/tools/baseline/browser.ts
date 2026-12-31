/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import type { BrowserContext, CDPSession, Page, Request } from "playwright-core";

import type { RecordedRequest, StartedRequest } from "./traffic.ts";

/** The throttled phone of the rewrite plan, Section 2: the profile every sheet-open number uses. */
export const THROTTLED_PHONE = {
  viewport: { width: 360, height: 640 },
  latencyMs: 150,
  downloadKbitPerSecond: 1600,
  uploadKbitPerSecond: 750,
  cpuSlowdown: 4,
} as const;

/** Slows one page's network and CPU to the throttled phone, or takes its network away. */
export async function throttle(context: BrowserContext, page: Page): Promise<CDPSession> {
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await setOffline(cdp, false);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLED_PHONE.cpuSlowdown });
  return cdp;
}

export async function setOffline(cdp: CDPSession, offline: boolean): Promise<void> {
  await cdp.send("Network.emulateNetworkConditions", {
    offline,
    latency: THROTTLED_PHONE.latencyMs,
    downloadThroughput: (THROTTLED_PHONE.downloadKbitPerSecond * 1000) / 8,
    uploadThroughput: (THROTTLED_PHONE.uploadKbitPerSecond * 1000) / 8,
  });
}

/**
 * Runs in the page with each frame: when a button with this name can be seen.
 * Playwright's own waiting looks only every half second after a while.
 */
export function shownAt(name: string): number | false {
  const buttons = [...document.querySelectorAll("button")];
  const shown = buttons.some(
    (button) => button.textContent?.trim() === name && button.getClientRects().length > 0,
  );
  return shown && Date.now();
}

/** Every request a browser context makes, its pages and service workers included. */
export class Recorder {
  /** Every request, when it starts, whether or not it ever finishes. */
  readonly started: StartedRequest[] = [];
  /** The requests that finished, with their sizes. */
  readonly finished: RecordedRequest[] = [];
  private readonly startTimes = new Map<Request, number>();
  private readonly pending = new Set<Promise<void>>();
  private lastActivity = Date.now();

  constructor(context: BrowserContext) {
    context.on("request", (request) => {
      const startedAt = Date.now();
      this.startTimes.set(request, startedAt);
      this.started.push({ url: request.url(), method: request.method(), startedAt });
      this.lastActivity = startedAt;
    });
    context.on("requestfinished", (request) => this.track(this.finish(request)));
    context.on("requestfailed", () => {
      this.lastActivity = Date.now();
    });
  }

  /** Waits until no request has started or finished for `quietMs`, or `maxMs` has passed. */
  async settle(quietMs: number, maxMs: number): Promise<number> {
    const deadline = Date.now() + maxMs;
    while (Date.now() - this.lastActivity < quietMs && Date.now() < deadline) await delay(100);
    await this.flush();
    return Math.min(Date.now(), deadline);
  }

  /** Waits for the sizes and bodies of the requests that have finished. */
  async flush(): Promise<void> {
    while (this.pending.size > 0) await Promise.all(this.pending);
  }

  private track(work: Promise<void>): void {
    this.pending.add(work);
    void work.finally(() => this.pending.delete(work));
  }

  private async finish(request: Request): Promise<void> {
    this.lastActivity = Date.now();
    // A response a service worker answered can leave these unresolved, so each has a time limit.
    const sizes = await settleWithin(request.sizes());
    const resourceType = request.resourceType();
    const response = resourceType === "script" ? await settleWithin(request.response()) : undefined;
    const body = response ? await settleWithin(response.body()) : undefined;
    this.finished.push({
      url: request.url(),
      method: request.method(),
      resourceType,
      transferBytes: sizes === undefined ? 0 : sizes.responseHeadersSize + sizes.responseBodySize,
      ...(body === undefined ? {} : { scriptBody: body }),
      startedAt: this.startTimes.get(request) ?? Date.now(),
    });
  }
}

/** The promise's value, or `undefined` if it fails or takes longer than `ms`. */
async function settleWithin<T>(promise: Promise<T>, ms = 5000): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
  });
  try {
    return await Promise.race([promise.catch(() => undefined), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
