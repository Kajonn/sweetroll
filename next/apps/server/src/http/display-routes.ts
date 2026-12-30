import { displayRoutes } from "@sweetroll/contracts";
import type { ErrorReporter } from "@sweetroll/rules";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { sceneImageAsset } from "../features/campaigns/scene-images.ts";
import {
  createDisplayCode,
  listDisplays,
  redeemDisplayCode,
  revokeDisplay,
} from "../features/displays/pairing.ts";
import { createPictures, drawMap, drawToken } from "../features/displays/pictures.ts";
import { type AskedByDisplay, findShown, type Shown } from "../features/displays/shown.ts";
import { readWholeScene } from "../features/scenes/records.ts";
import type { AssetStore } from "../kernel/asset-store.ts";
import type { Kernel } from "../kernel/command.ts";
import { commandResult } from "./commands.ts";
import { openDisplayStream } from "./display-stream.ts";
import { HttpError } from "./errors.ts";
import { MinuteCounter, overBudget, type RateLimits } from "./rate-limits.ts";
import type { Binary, Mount } from "./router.ts";
import type { Streams } from "./streams.ts";

export type DisplayDependencies = {
  readonly pool: Pool;
  readonly kernel: Kernel;
  readonly assets: AssetStore;
  readonly streams: Streams;
  readonly reportError: ErrorReporter;
  readonly rateLimits: RateLimits;
  /** The budgets of IP addresses. */
  readonly anonymous: MinuteCounter;
};

type Call = {
  readonly params: { readonly displayId: string; readonly sceneId: string };
  readonly request: FastifyRequest;
  readonly reply: FastifyReply;
};

const notFound = () => new HttpError("not_found", "Not found.");

function askedBy({ params, request }: Call): AskedByDisplay {
  const secret = request.headers["x-display-secret"];
  return { ...params, secret: typeof secret === "string" ? secret : undefined };
}

export function registerDisplayRoutes(mount: Mount, deps: DisplayDependencies): void {
  const { pool, kernel, assets, anonymous, rateLimits } = deps;
  const reads = new MinuteCounter(rateLimits.displayReadsPerMinute);
  const pairings = new MinuteCounter(rateLimits.pairingsPerMinute);
  const wrongCodes = new MinuteCounter(rateLimits.wrongCodesPerMinute);
  const pictures = createPictures();

  mount(displayRoutes.createDisplayCode, async ({ principal, params, request, reply }) =>
    commandResult(reply, await createDisplayCode(kernel, principal, params, { requestId: request.id })),
  );
  mount(displayRoutes.listDisplays, async ({ principal, params, reply }) =>
    commandResult(reply, await listDisplays(pool, principal, params)),
  );
  mount(displayRoutes.revokeDisplay, async ({ principal, params, request, reply }) =>
    commandResult(reply, await revokeDisplay(kernel, principal, params, { requestId: request.id })),
  );
  mount(displayRoutes.redeemDisplayCode, async ({ body, request, reply }) => {
    const now = Date.now();
    if (!pairings.take(request.ip, now)) throw overBudget(reply, now);
    const paired = await redeemDisplayCode(pool, body.code);
    if (!paired.ok && !wrongCodes.take("all", now)) throw overBudget(reply, now);
    return commandResult(reply, paired);
  });

  /** What the display may see. Every reason why it may not looks the same to it. */
  async function enter(call: Call): Promise<Shown> {
    const shown = await findShown(pool, askedBy(call));
    const now = Date.now();
    if (shown === undefined) {
      anonymous.take(call.request.ip, now);
      throw notFound();
    }
    if (!reads.take(shown.displayId, now)) throw overBudget(call.reply, now);
    return shown;
  }

  /** Whether the display may see the picture is asked again when drawing it took a while. */
  async function picture(
    call: Call,
    allows: (shown: Shown) => boolean,
    key: string,
    draw: () => Promise<Buffer | undefined>,
  ): Promise<Binary> {
    const found = await pictures.get(key, draw);
    if (found === undefined) throw notFound();
    if (found.drawn) {
      const shown = await findShown(pool, askedBy(call));
      if (shown === undefined || !allows(shown)) throw notFound();
    }
    return { contentType: "image/webp", bytes: found.bytes };
  }

  async function bytesOf(fileId: string): Promise<Buffer | undefined> {
    const asset = await sceneImageAsset(pool, fileId);
    return asset && assets.read(asset, "image");
  }

  mount(displayRoutes.streamShownScene, async (call) =>
    openDisplayStream(
      deps.streams,
      await enter(call),
      () => findShown(pool, askedBy(call)),
      deps.reportError,
    ),
  );
  mount(displayRoutes.downloadShownMap, async (call) => {
    const { rev } = call.query;
    const isNow = ({ imageRevision }: Shown) => imageRevision === rev;
    const shown = await enter(call);
    if (!isNow(shown)) throw notFound();
    return picture(call, isNow, `map ${shown.sceneId} ${rev}`, async () => {
      const whole = await readWholeScene(pool, shown.sceneId);
      // By now there may be another map, which the display hears of.
      if (whole?.scene.imageRevision !== rev) return undefined;
      const bytes = await bytesOf(whole.scene.backgroundFileId);
      return bytes && drawMap(bytes, whole.fog);
    });
  });
  mount(displayRoutes.downloadShownToken, async (call) => {
    const tokenId = call.params.tokenId.toLowerCase();
    const file = call.query.file.toLowerCase();
    const isShown = ({ tokens }: Shown) =>
      tokens.some((token) => token.tokenId === tokenId && token.imageFileId === file);
    if (!isShown(await enter(call))) throw notFound();
    return picture(call, isShown, `token ${file}`, async () => {
      const bytes = await bytesOf(file);
      return bytes && drawToken(bytes);
    });
  });
}
