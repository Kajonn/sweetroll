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
import { findOnDisplay, findShown, type Shown } from "../features/displays/shown.ts";
import { readWholeScene } from "../features/scenes/records.ts";
import { showScene } from "../features/scenes/show.ts";
import type { AssetStore } from "../kernel/asset-store.ts";
import type { Kernel } from "../kernel/command.ts";
import { commandResult, splitCommand } from "./commands.ts";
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

type Call<Params = { readonly displayId: string; readonly sceneId: string }> = {
  readonly params: Params;
  readonly request: FastifyRequest;
  readonly reply: FastifyReply;
};

const notFound = () => new HttpError("not_found", "Not found.");

function askedBy<Params>({ params, request }: Call<Params>) {
  const secret = request.headers["x-display-secret"];
  return { ...params, secret: typeof secret === "string" ? secret : undefined };
}

export function registerDisplayRoutes(mount: Mount, deps: DisplayDependencies): void {
  const { pool, kernel, assets, anonymous, rateLimits } = deps;
  const reads = new MinuteCounter(rateLimits.displayReadsPerMinute);
  const pairings = new MinuteCounter(rateLimits.pairingsPerMinute);
  const wrongCodes = new MinuteCounter(rateLimits.wrongCodesPerMinute);
  const pictures = createPictures();

  mount(displayRoutes.showScene, async ({ principal, params, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    return commandResult(reply, await showScene(kernel, principal, { ...params, ...input }, meta));
  });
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

  /** What was found for the display. Every reason why it may not see it looks the same to it. */
  function admit<Found extends { displayId: string }>(
    { request, reply }: Pick<Call, "request" | "reply">,
    found: Found | undefined,
  ): Found {
    const now = Date.now();
    if (found === undefined) {
      anonymous.take(request.ip, now);
      throw notFound();
    }
    if (!reads.take(found.displayId, now)) throw overBudget(reply, now);
    return found;
  }
  const enter = async (call: Call): Promise<Shown> => admit(call, await findShown(pool, askedBy(call)));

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

  mount(displayRoutes.streamDisplay, async (call) => {
    const find = () => findOnDisplay(pool, askedBy(call));
    const { displayId, campaignId } = admit(call, await find());
    return openDisplayStream(
      deps.streams,
      { displayId, campaignId },
      async () => (await find())?.shown,
      deps.reportError,
    );
  });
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
