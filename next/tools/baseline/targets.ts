import { randomUUID } from "node:crypto";
import type { APIRequestContext, BrowserContext, Locator, Page } from "playwright-core";

export type Role = "player" | "gm";

/** A character and a campaign to measure, created fresh for each measurement. */
export type Prepared = { sheetPath: string; campaignPath: string; campaignTitle: string };

/**
 * What the script needs to know about one app: how a browser context signs in,
 * how the measured character and campaign are made, and what shows that a
 * screen is ready. The rewrite adds its own target once its web client exists.
 */
export type Target = {
  name: string;
  /** Path prefixes the web server forwards to the app server; requests under them are API calls. */
  serverPaths: readonly string[];
  signIn(context: BrowserContext, baseUrl: string, role: Role): Promise<void>;
  prepare(player: BrowserContext, gm: BrowserContext, baseUrl: string): Promise<Prepared>;
  /** The first roll button on the measured sheet. */
  rollButton(page: Page): Locator;
  /** Something that shows the GM's campaign screen has loaded. */
  campaignReady(page: Page, prepared: Prepared): Locator;
};

async function postJson(request: APIRequestContext, baseUrl: string, path: string, data: unknown) {
  const response = await request.post(new URL(path, baseUrl).href, {
    data,
    headers: { Origin: new URL(baseUrl).origin },
  });
  if (!response.ok()) throw new Error(`POST ${path}: ${response.status()} ${await response.text()}`);
  return (await response.json()) as Record<string, unknown>;
}

/** The seeded reference d20 system of the current app. */
const LEGACY_D20_VERSION = "a0000000-0000-5000-8000-000000000002";
/** Test identities of the current app's test sign-in (`SWEETROLL_TEST_AUTH=1`). */
const LEGACY_CODES: Record<Role, string> = { player: "code-test-a", gm: "code-test-b" };

/**
 * The current app (outside `next/`), served as a production build: `vite preview`
 * in front of the HTTP server started with `NODE_ENV=production` and
 * `SWEETROLL_TEST_AUTH=1`.
 */
export const legacyTarget: Target = {
  name: "legacy",
  // The production build asks `/dev/signin/codes` on every load to detect test sign-in.
  serverPaths: ["/api/", "/dev/"],
  async signIn(context, baseUrl, role) {
    await postJson(context.request, baseUrl, "/dev/signin", {
      code: LEGACY_CODES[role],
      redirectUri: new URL("/cb", baseUrl).href,
    });
  },
  async prepare(player, gm, baseUrl) {
    const stamp = randomUUID().slice(0, 8);
    const campaignTitle = `Baseline campaign ${stamp}`;
    const { campaign } = (await postJson(gm.request, baseUrl, "/api/campaigns", {
      title: campaignTitle,
      systemVersionId: LEGACY_D20_VERSION,
      idempotencyKey: randomUUID(),
    })) as { campaign: { campaignId: string } };
    const { character } = (await postJson(player.request, baseUrl, "/api/characters", {
      systemVersionId: LEGACY_D20_VERSION,
      entityDefinitionId: "character",
      name: `Baseline hero ${stamp}`,
      idempotencyKey: randomUUID(),
    })) as { character: { characterId: string } };
    return {
      sheetPath: `/characters/${character.characterId}`,
      campaignPath: `/campaigns/${campaign.campaignId}`,
      campaignTitle,
    };
  },
  rollButton: (page) => page.getByRole("button", { name: "Check", exact: true }).first(),
  campaignReady: (page, prepared) => page.getByRole("heading", { name: prepared.campaignTitle }).first(),
};

export const TARGETS: Record<string, Target> = { legacy: legacyTarget };
