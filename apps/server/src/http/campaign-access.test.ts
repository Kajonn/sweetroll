import {
  apiRoutes,
  type Campaign,
  type CampaignTemplate,
  type CharacterSheet,
  type Content,
  type Media,
  type Proposal,
  type SceneState,
} from "@sweetroll/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTestApi, clientFor, GENEROUS_LIMITS, key, type TestClient } from "../testing/api.ts";
import { openTestTable, type TestTable } from "../testing/campaigns.ts";
import { createTestCharacter, publishRules } from "../testing/characters.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../testing/database.ts";
import { createTestAssets, picture, type TestAssets } from "../testing/images.ts";

// Who gets through to every route of a campaign. A request that is let in
// names a revision that nothing has, so that it answers without changing what
// the next one asks about.

const PEOPLE = ["owner", "co-GM", "player", "other player", "removed", "stranger"] as const;
type Person = (typeof PEOPLE)[number];

/** Everything in a campaign that a route can name. */
type Things = {
  table: TestTable;
  note: Content;
  template: CampaignTemplate;
  proposal: Proposal;
  image: Media;
  offered: CharacterSheet;
  invitationId: string;
  scene: SceneState;
};
type Revisions = Record<
  "campaign" | "note" | "template" | "proposal" | "character" | "scene" | "one",
  number
>;
type Asked = {
  readonly people: Record<Person, TestClient>;
  readonly at: Revisions;
  readonly png: string;
  readonly versionId: string;
  readonly fileId: string;
};

const text = { title: "The bridge", body: "It is out." };
const upload = ({ png }: Asked) => ({
  description: "A bridge",
  contentType: "image/png",
  dataBase64: png,
});
const onCampaign = ({ at }: Asked) => ({ expectedCampaignRevision: at.campaign });
const onNote = ({ at }: Asked) => ({ expectedContentRevision: at.note });
const onTemplate = ({ at }: Asked) => ({ expectedTemplateRevision: at.template });
const onProposal = ({ at }: Asked) => ({ expectedProposalRevision: at.proposal });
const onInvitation = (asked: Asked) => ({ ...onCampaign(asked), expectedInvitationRevision: asked.at.one });
const onCharacter = (asked: Asked) => ({
  ...onCampaign(asked),
  expectedCharacterRevision: asked.at.character,
});
const onScene = ({ at }: Asked) => ({ expectedSceneRevision: at.scene });
const token = { label: "Silt", x: 0.5, y: 0.5, size: 0.1, visible: true, imageFileId: null };
const asPlayer = ({ people }: Asked) => ({ targetUserId: people.player.userId });
const item = { kind: "item", content: { name: "Hooded lantern" } };
const nothing = () => undefined;

/**
 * For each route who is let in (`+`), refused (`3`) and told that there is
 * no such thing (`4`): owner, co-GM, player, other player, removed, stranger.
 */
const ACCESS: Record<string, readonly [answers: string, body: (asked: Asked) => object | undefined]> = {
  readCampaign: ["++++44", nothing],
  updateCampaign: ["++3344", (asked) => ({ title: "Reed Keep", ...onCampaign(asked) })],
  archiveCampaign: ["++3344", onCampaign],
  recoverCampaign: ["++3344", onCampaign],
  readCampaignOverview: ["++++44", nothing],
  readCampaignSession: ["++++44", nothing],
  readCampaignCreationOptions: ["++++44", nothing],
  listCampaignMembers: ["++++44", nothing],
  changeMemberRole: ["+33344", (asked) => ({ role: "co_gm", ...onCampaign(asked) })],
  // It is the other player that the path names, who may leave.
  removeMember: ["++3+44", onCampaign],
  listInvitations: ["++3344", nothing],
  issueInvitation: ["++3344", (asked) => ({ intendedRole: "player", ...onCampaign(asked) })],
  rotateInvitation: ["++3344", onInvitation],
  revokeInvitation: ["++3344", onInvitation],

  listCampaignCharacters: ["++++44", nothing],
  createCampaignCharacter: [
    "++++44",
    (asked) => ({ name: "Silt", entityDefinitionId: "character", ...onCampaign(asked) }),
  ],
  listClaimableCharacters: ["++++44", nothing],
  assignCampaignCharacter: ["++3344", (asked) => ({ controllerUserIds: [], ...onCharacter(asked) })],
  claimCampaignCharacter: ["44+444", onCharacter],

  listCampaignContent: ["++++44", nothing],
  createCampaignContent: ["++++44", () => ({ ...text, audience: "owner_only" })],
  previewCampaignContent: ["++3344", asPlayer],
  readCampaignContent: ["++++44", nothing],
  updateCampaignContent: ["++3344", (asked) => ({ ...text, ...onNote(asked) })],
  hideCampaignContent: ["++3344", onNote],
  replaceContentGrants: ["++3344", (asked) => ({ grantedUserIds: [], ...onNote(asked) })],
  // Only who can recover a note finds out that there is something to recover.
  recoverCampaignContent: ["++4444", onNote],

  listCampaignActivity: ["++++44", nothing],
  exportCampaign: ["++3344", () => ({})],
  listTableThrows: ["++++44", nothing],
  readCampaignCompositionOptions: ["++3344", nothing],
  checkCampaignComposition: [
    "++3344",
    ({ versionId }) => ({ target: { systemVersionId: versionId, extensions: [] } }),
  ],
  changeCampaignComposition: [
    "++3344",
    (asked) => ({ target: { systemVersionId: asked.versionId, extensions: [] }, ...onCampaign(asked) }),
  ],

  listCampaignTemplates: ["++++44", nothing],
  createCampaignTemplate: ["++3344", () => item],
  listCampaignTemplateBases: ["++3344", nothing],
  previewCampaignTemplates: ["++3344", asPlayer],
  readCampaignTemplate: ["++++44", nothing],
  updateCampaignTemplate: ["++3344", (asked) => ({ content: item.content, ...onTemplate(asked) })],
  archiveCampaignTemplate: ["++3344", onTemplate],
  recoverCampaignTemplate: ["++3344", onTemplate],
  shareCampaignTemplate: ["++3344", (asked) => ({ audience: "gm_only", grants: [], ...onTemplate(asked) })],
  readCampaignTemplateImage: ["++++44", nothing],
  setCampaignTemplateImage: ["++3344", (asked) => ({ ...upload(asked), ...onTemplate(asked) })],
  removeCampaignTemplateImage: ["++3344", onTemplate],
  downloadCampaignTemplateImage: ["++++44", nothing],
  downloadCampaignTemplateImageThumbnail: ["++++44", nothing],

  listItemProposals: ["++++44", nothing],
  submitItemProposal: ["33++44", () => item],
  readItemProposal: ["+++444", nothing],
  approveItemProposal: ["++3444", (asked) => ({ expectedImageRevision: 1, ...onProposal(asked) })],
  rejectItemProposal: ["++3444", onProposal],
  readItemProposalImage: ["+++444", nothing],
  setItemProposalImage: [
    "33+444",
    (asked) => ({ ...upload(asked), expectedImageRevision: 1, ...onProposal(asked) }),
  ],
  removeItemProposalImage: ["33+444", (asked) => ({ expectedImageRevision: 1, ...onProposal(asked) })],
  downloadItemProposalImage: ["+++444", nothing],
  downloadItemProposalImageThumbnail: ["+++444", nothing],

  listCampaignImages: ["++3344", nothing],
  uploadCampaignImage: ["++3344", ({ png }) => ({ name: "Yard", contentType: "image/png", dataBase64: png })],
  deleteCampaignImage: ["++3344", ({ at }) => ({ expectedRevision: at.one })],
  downloadCampaignImage: ["++3344", nothing],
  downloadCampaignImageThumbnail: ["++3344", nothing],

  showScene: ["++3344", () => ({ sceneId: null })],
  createDisplayCode: ["++3344", nothing],
  listDisplays: ["++3344", nothing],

  listScenes: ["++3344", nothing],
  createScene: ["++3344", ({ fileId }) => ({ backgroundFileId: fileId })],
  // For a player there is no such scene.
  readScene: ["++4444", nothing],
  replaceSceneBackground: ["++4444", (asked) => ({ backgroundFileId: asked.fileId, ...onScene(asked) })],
  editSceneFog: [
    "++4444",
    (asked) => ({ op: { mode: "reveal", runs: [{ x: 0.5, y: 0.5, r: 0.1 }] }, ...onScene(asked) }),
  ],
  placeSceneToken: ["++4444", (asked) => ({ ...token, ...onScene(asked) })],
  moveSceneToken: ["++4444", (asked) => ({ x: 0.1, y: 0.1, ...onScene(asked) })],
  removeSceneToken: ["++4444", onScene],
};

/** Routes that are not about one campaign and what is in it; the ones with a token have tests of their own. */
const ELSEWHERE = new Set([
  "listCampaigns",
  "createCampaign",
  "reviewInvitation",
  "acceptInvitation",
  "declineInvitation",
  // Everyone brings a character of their own.
  "adoptCampaignCharacter",
  // Works once for each display.
  "revokeDisplay",
  // Does not end; who may follow a campaign is tested with the streams.
  "streamCampaignEvents",
]);

/** A body with a key of its own, when the route takes one. */
const keyed = ({ body }: (typeof apiRoutes)[number], sent: object | undefined) =>
  sent && { ...(body?.properties.idempotencyKey && key()), ...sent };

const campaignRoutes = apiRoutes.filter(
  ({ id, path }) => /campaign|content|invitations|^\/scenes/i.test(path) && !ELSEWHERE.has(id),
);

describe.skipIf(!hasTestDatabase)("access to a campaign", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let assets: TestAssets;
  let people: Record<Person, TestClient>;
  let png: string;
  let versionId: string;
  let here: Things;
  let elsewhere: Things;

  async function fill(table: TestTable): Promise<Things> {
    const { owner, player } = people;
    async function made<T>(client: TestClient, path: string, body: object, method = "POST"): Promise<T> {
      const answer = await client.call<T>(method, path, { ...key(), ...body });
      if (answer.status >= 300)
        throw new Error(`${path} answered ${answer.status}: ${JSON.stringify(answer.body)}`);
      return answer.body;
    }
    const picture = { description: "A bridge", contentType: "image/png", dataBase64: png };
    const template = await made<CampaignTemplate>(owner, `${table.path}/item-templates`, item);
    await made(
      owner,
      `${table.path}/item-templates/${template.templateId}/image`,
      { ...picture, expectedTemplateRevision: 1 },
      "PUT",
    );
    const proposal = await made<Proposal>(player, `${table.path}/item-proposals`, item);
    await made(
      player,
      `${table.path}/item-proposals/${proposal.proposalId}/image`,
      { ...picture, expectedProposalRevision: 1, expectedImageRevision: 0 },
      "PUT",
    );
    const { body: offered } = await table.send<CharacterSheet>("POST", "/characters", {
      name: "Silt",
      entityDefinitionId: "character",
    });
    const { body: assigned } = await table.send<CharacterSheet>(
      "POST",
      `/characters/${offered.characterId}/assign`,
      {
        controllerUserIds: [],
        designateClaimants: [player.userId],
        expectedCharacterRevision: offered.revision,
      },
    );
    const { body: invitation } = await table.send<{ invitationId: string }>("POST", "/invitations", {
      intendedRole: "player",
    });
    const image = await made<Media>(owner, `${table.path}/images`, {
      name: "Yard",
      contentType: "image/png",
      dataBase64: png,
    });
    const { sceneId } = await made<SceneState>(owner, `${table.path}/scenes`, {
      backgroundFileId: image.fileId,
    });
    return {
      table,
      scene: await made(owner, `/scenes/${sceneId}/tokens`, { ...token, expectedSceneRevision: 1 }),
      note: await made(owner, `${table.path}/content`, { ...text, audience: "all_players" }),
      template: await table.get(`/item-templates/${template.templateId}`),
      proposal: await table.get(`/item-proposals/${proposal.proposalId}`),
      image,
      offered: assigned,
      invitationId: invitation.invitationId,
    };
  }

  beforeAll(async () => {
    db = await createTestDatabase();
    assets = await createTestAssets(db.pool);
    ({ app } = await buildTestApi(db.pool, { rateLimits: GENEROUS_LIMITS, assets: assets.store }));
    png = (await picture("#335577")).toString("base64");
    const clients = await Promise.all(
      PEOPLE.map((name) => clientFor(app, name.toLowerCase().replace(" ", "-"))),
    );
    people = Object.fromEntries(PEOPLE.map((name, index) => [name, clients[index]])) as typeof people;
    ({ versionId } = await publishRules(db.pool, people.owner));
    const open = async () => {
      const table = await openTestTable(people.owner, versionId);
      await table.join(people["co-GM"], "co_gm");
      await table.join(people.player);
      await table.join(people["other player"]);
      await table.join(people.removed);
      await table.remove(people.removed);
      return fill(table);
    };
    here = await open();
    elsewhere = await open();
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
    await assets?.remove();
  });

  /** The path of a route in one campaign, naming things that may be in another. */
  const pathOf = (path: string, { table, scene }: Things, things: Things): string => {
    const files = path.includes("item-templates")
      ? things.template.image
      : path.includes("item-proposals")
        ? things.proposal.image
        : things.image;
    const ids: Record<string, string | undefined> = {
      campaignId: table.campaignId,
      contentId: things.note.contentId,
      templateId: things.template.templateId,
      proposalId: things.proposal.proposalId,
      characterId: things.offered.characterId,
      invitationId: things.invitationId,
      userId: people["other player"].userId,
      fileId: files?.fileId,
      sceneId: scene.sceneId,
      tokenId: things.scene.tokens[0]?.tokenId,
    };
    return path.replace(/\{(\w+)\}/g, (_all, name: string) => ids[name] ?? "missing");
  };

  const revisionsOf = async ({
    table,
    note,
    template,
    proposal,
    offered,
    scene,
  }: Things): Promise<Revisions> => ({
    campaign: (await table.get<Campaign>()).revision,
    note: note.revision,
    template: template.revision,
    proposal: proposal.revision,
    character: offered.revision,
    scene: scene.revision,
    one: 1,
  });
  const STALE: Revisions = {
    campaign: 999,
    note: 999,
    template: 999,
    proposal: 999,
    character: 999,
    scene: 999,
    one: 999,
  };

  it("has a row for every route of a campaign", () => {
    expect(campaignRoutes.map(({ id }) => id).sort()).toEqual(Object.keys(ACCESS).sort());
  });

  it.each(campaignRoutes)("$id", async (route) => {
    const { id, method, path } = route;
    const [answers, body] = ACCESS[id] ?? ["", nothing];
    const at = await revisionsOf(here);
    const seen = await Promise.all(
      PEOPLE.map(async (name, index) => {
        const sent = body({
          people,
          at: answers[index] === "+" ? STALE : at,
          png,
          versionId,
          fileId: here.image.fileId,
        });
        const url = pathOf(path, here, here);
        const { status } = await people[name].call(method, url, keyed(route, sent));
        if (status === 401 || status === 400 || status >= 500) return `${status}`;
        return status === 403 ? "3" : status === 404 ? "4" : "+";
      }),
    );
    expect(seen.join("")).toBe(answers);
  });

  const naming = campaignRoutes.filter(({ path }) =>
    /\{(?!campaignId|contentId|sceneId|userId)\w+\}/.test(path),
  );

  it.each(naming)("$id finds nothing of another campaign", async (route) => {
    const { id, method, path } = route;
    const [answers, body] = ACCESS[id] ?? ["", nothing];
    const { campaign, scene } = await revisionsOf(here);
    const at = { ...(await revisionsOf(elsewhere)), campaign, scene };
    // By the first person who is let in when it is this campaign's.
    const client = people[PEOPLE[answers.indexOf("+")] ?? "owner"];
    const sent = body({ people, at, png, versionId, fileId: here.image.fileId });
    const { status } = await client.call(method, pathOf(path, here, elsewhere), keyed(route, sent));
    expect(status).toBe(404);
  });

  it("lets only the owner of a character bring it", async () => {
    const hero = await createTestCharacter(people.player, versionId);
    const answers = PEOPLE.map(async (name) => {
      const sent = {
        ...onCharacter({ people, at: STALE, png, versionId, fileId: here.image.fileId }),
        acknowledgedDisclosure: true,
        ...key(),
      };
      const url = `${here.table.path}/characters/${hero.characterId}/adopt`;
      return (await people[name].call("POST", url, sent)).status;
    });
    expect(await Promise.all(answers)).toEqual([404, 404, 409, 404, 404, 404]);
  });

  it("lets only the GMs revoke a display", async () => {
    const { table } = here;
    const answers = PEOPLE.map(async (name) => {
      const { rows } = await db.pool.query<{ id: string }>(
        `INSERT INTO displays (id, campaign_id, secret_hash, created_at)
         VALUES (gen_random_uuid(), $1, repeat('0', 64), now()) RETURNING id`,
        [table.campaignId],
      );
      return (await people[name].call("POST", `${table.path}/displays/${rows[0]?.id}/revoke`)).status;
    });
    expect(await Promise.all(answers)).toEqual([200, 200, 403, 403, 404, 404]);
  });
});
