import { randomUUID } from "node:crypto";
import { derivedTemplateDocument } from "@sweetroll/rules/fixtures";
import sharp from "sharp";
import { expect } from "vitest";
import { type Member, openTable, type Sheet, tableScopes } from "./campaign.ts";
import { publishSystem, type Revision } from "./publish.ts";
import { type ScenarioActor, scenario } from "./runner.ts";

/**
 * Things that a GM adds to a campaign through public API v1: items made from
 * nothing or from an item of the rules, who may see them, their art, placing
 * them on a sheet, and what players suggest.
 */
type Image = { fileId: string; description: string; contentType: string; width: number; height: number };
type Template = Revision & {
  templateId: string;
  creatorId: string;
  kind: string;
  audience: string;
  grants: Array<{ userId: string; generation: number }>;
  status: string;
  contentRevision: number;
  image?: Image;
  content: {
    name: string;
    description?: string;
    notes?: string;
    defaultQuantity?: number;
    defaultValues?: Record<string, unknown>;
    base?: { templateId: string; versionId: string };
  };
};
type Page = { templates: Template[]; nextCursor: string | null };
type Proposal = Revision & {
  proposalId: string;
  submitterId: string;
  kind: string;
  content: { name: string };
  status: string;
  imageRevision?: number;
  image?: Image | null;
  decision: { actorId: string; reason: string | null } | null;
  approvedTemplateId: string | null;
  eligibility?: { canApprove: boolean; reason: string | null };
};
type ImageState = { revision: number; image: Image | null; parentRevision?: number };
const key = () => ({ idempotencyKey: randomUUID() });
const at = (template: Revision) => ({ expectedTemplateRevision: template.revision });

async function tableWithSword(gm: ScenarioActor) {
  const { systemId, versionId } = await publishSystem(gm, derivedTemplateDocument());
  return { systemId, versionId, table: await openTable(gm, versionId, "The Drowned Abbey") };
}
const author = [...tableScopes, "systems:read", "systems:write"] as const;

scenario(
  "campaign templates: write, share, archive and place on a sheet",
  async ({ actor, phase }) => {
    const gm = await actor("ada", author);
    const mara = await actor("bob", tableScopes);
    const tam = await actor("cara", tableScopes);
    const stranger = await actor("dan", tableScopes);
    const { table, versionId } = await tableWithSword(gm);
    await table.join(mara);
    await table.join(tam);
    const items = `${table.path}/item-templates` as const;
    const generationOf = async (userId: string) =>
      (await gm.json<{ members: Member[] }>(`GET ${table.path}/members`)).members.find(
        (member) => member.userId === userId,
      )!.generation;
    const names = async (who: ScenarioActor, query = "") =>
      (await who.json<Page>(`GET ${items}${query}`)).templates.map(({ content }) => content.name).sort();

    await phase("Write");
    const request = {
      kind: "item",
      content: { name: "Hooded lantern", description: "Burns for six turns.", defaultQuantity: 2 },
      ...key(),
    };
    let lantern = await gm.json<Template>(`POST ${items}`, request, 201);
    expect(lantern).toMatchObject({
      creatorId: gm.actorId,
      kind: "item",
      audience: "all_players",
      grants: [],
      status: "active",
      revision: 1,
      contentRevision: 1,
      content: { name: "Hooded lantern", defaultQuantity: 2 },
    });
    expect(await gm.json(`POST ${items}`, request, 201)).toEqual(lantern);
    const relic = await gm.command<Template>(
      `POST ${items}`,
      { kind: "item", audience: "gm_only", content: { name: "Drowned relic" } },
      201,
    );
    const curse = await gm.command<Template>(
      `POST ${items}`,
      { kind: "effect", content: { name: "Waterlogged" } },
      201,
    );
    await gm.status(`POST ${items}`, 400, {
      kind: "effect",
      content: { name: "Heavy", defaultQuantity: 2 },
      ...key(),
    });
    await mara.status(`POST ${items}`, 403, { kind: "item", content: { name: "Mine" }, ...key() });
    await stranger.status(`POST ${items}`, 404, { kind: "item", content: { name: "Mine" }, ...key() });

    await phase("Make one from an item of the rules");
    const bases = await gm.json<{ templates: Array<{ id: string }> }>(`GET ${items}/bases`);
    expect(bases.templates.map(({ id }) => id)).toEqual(["sword"]);
    await mara.status(`GET ${items}/bases`, 403);
    const blade = await gm.command<Template>(
      `POST ${items}`,
      {
        kind: "item",
        baseTemplateId: "sword",
        content: { name: "Silver blade", defaultValues: { damage_bonus: 5 } },
      },
      201,
    );
    expect(blade.content).toMatchObject({
      base: { templateId: "sword", versionId },
      defaultValues: { damage_bonus: 5 },
    });
    await gm.status(`POST ${items}`, 400, {
      kind: "item",
      baseTemplateId: "axe",
      content: { name: "Axe" },
      ...key(),
    });
    await gm.status(`POST ${items}`, 400, {
      kind: "item",
      baseTemplateId: "sword",
      content: { name: "Too good", defaultValues: { damage_bonus: 99 } },
      ...key(),
    });
    await gm.status(`POST ${items}`, 400, {
      kind: "item",
      content: { name: "No base", defaultValues: { damage_bonus: 1 } },
      ...key(),
    });

    await phase("Read");
    expect(await names(gm)).toEqual(["Drowned relic", "Hooded lantern", "Silver blade", "Waterlogged"]);
    expect(await names(mara)).toEqual(["Hooded lantern", "Silver blade", "Waterlogged"]);
    expect(await names(gm, "?kind=effect")).toEqual(["Waterlogged"]);
    await mara.status(`GET ${items}/${relic.templateId}`, 404);
    expect(await mara.json(`GET ${items}/${lantern.templateId}`)).toMatchObject({
      content: { name: "Hooded lantern" },
    });
    await stranger.status(`GET ${items}`, 404);
    await stranger.status(`GET ${items}/${lantern.templateId}`, 404);
    const first = await gm.json<Page>(`GET ${items}?limit=3`);
    const rest = await gm.json<Page>(`GET ${items}?limit=3&cursor=${encodeURIComponent(first.nextCursor!)}`);
    expect(new Set([...first.templates, ...rest.templates].map(({ templateId }) => templateId)).size).toBe(4);
    expect(rest.nextCursor).toBeNull();

    await phase("Edit");
    const before = lantern;
    lantern = await gm.command<Template>(`PATCH ${items}/${lantern.templateId}`, {
      content: { name: "Hooded lantern", description: "Smells of fish." },
      ...at(lantern),
    });
    expect(lantern).toMatchObject({
      revision: 2,
      contentRevision: 2,
      content: { description: "Smells of fish." },
    });
    await gm.status(`PATCH ${items}/${lantern.templateId}`, 409, {
      content: { name: "Late" },
      ...at(before),
      ...key(),
    });
    await mara.status(`PATCH ${items}/${lantern.templateId}`, 403, {
      content: { name: "Mine" },
      ...at(lantern),
      ...key(),
    });

    await phase("Place on a sheet");
    const hero = await table.create("Mara", [mara.actorId]);
    const sheet = `/characters/${hero.characterId}` as const;
    type Offer = {
      templates: Array<{
        id: string;
        label: string;
        source?: { kind: string; templateId?: string; templateRevision?: number };
      }>;
    };
    const offers = async (who: ScenarioActor) =>
      (await who.json<Offer>(`GET ${sheet}/templates`)).templates.filter(
        ({ source }) => source?.kind === "campaign",
      );
    const offered = await offers(mara);
    expect(offered.map(({ label }) => label).sort()).toEqual([
      "Hooded lantern",
      "Silver blade",
      "Waterlogged",
    ]);
    // What only GMs may see is not offered on a player's sheet, not even to the GM.
    expect((await offers(gm)).map(({ label }) => label)).not.toContain("Drowned relic");
    const sourceOf = (name: string) => offered.find(({ label }) => label === name)!.source!;
    const place = (entryId: string, source: object, expectedRevision: number, extra: object = {}) => ({
      entryId,
      slotId: "inventory",
      templateId: null,
      source,
      expectedRevision,
      ...extra,
    });
    const [lamp, sword] = [randomUUID(), randomUUID()];
    let { revision } = await mara.command<Revision>(
      `POST ${sheet}/entries`,
      place(lamp, sourceOf("Hooded lantern"), hero.revision),
    );
    ({ revision } = await mara.command<Revision>(
      `POST ${sheet}/entries`,
      place(sword, sourceOf("Silver blade"), revision),
    ));
    const placed = async () => (await mara.json<Sheet>(`GET ${sheet}`)).entries;
    expect((await placed()).find(({ entryId }) => entryId === lamp)).toMatchObject({
      templateId: null,
      values: { name: "Hooded lantern", description: "Smells of fish." },
    });
    expect((await placed()).find(({ entryId }) => entryId === sword)).toMatchObject({
      values: { damage_bonus: 5 },
    });
    const hit = await mara.command<Revision & { roll: { total: number } }>(
      `POST ${sheet}/actions/sword_damage`,
      { entryId: sword, expectedRevision: revision },
    );
    expect(hit.roll.total).toBeGreaterThan(0);

    await phase("A copy on a sheet does not follow its template");
    const stale = sourceOf("Hooded lantern");
    lantern = await gm.command<Template>(`PATCH ${items}/${lantern.templateId}`, {
      content: { name: "Broken lantern" },
      ...at(lantern),
    });
    expect((await placed()).find(({ entryId }) => entryId === lamp)).toMatchObject({
      values: { name: "Hooded lantern" },
    });
    await mara.status(`POST ${sheet}/entries`, 409, { ...place(randomUUID(), stale, revision), ...key() });
    await mara.status(`POST ${sheet}/entries`, 404, {
      ...place(
        randomUUID(),
        { ...stale, templateId: relic.templateId, templateRevision: 1, contentRevision: 1 },
        revision,
      ),
      ...key(),
    });

    await phase("Archive and recover");
    const archived = await gm.command<Template>(`POST ${items}/${lantern.templateId}/archive`, at(lantern));
    expect(archived).toMatchObject({
      status: "archived",
      revision: lantern.revision + 1,
      contentRevision: lantern.contentRevision,
    });
    expect(await names(mara)).not.toContain("Broken lantern");
    await mara.status(`GET ${items}/${lantern.templateId}`, 404);
    expect(await names(gm, "?status=archived")).toEqual(["Broken lantern"]);
    expect((await offers(mara)).map(({ label }) => label)).not.toContain("Broken lantern");
    await gm.status(`PATCH ${items}/${lantern.templateId}`, 409, {
      content: { name: "Late" },
      ...at(archived),
      ...key(),
    });
    await gm.command(`POST ${items}/${lantern.templateId}/recover`, at(archived));
    expect(await names(mara)).toContain("Broken lantern");

    await phase("Share with one player");
    const grant = { userId: tam.actorId, generation: await generationOf(tam.actorId) };
    const share = `POST ${items}/${relic.templateId}/sharing` as const;
    await gm.status(share, 400, {
      audience: "selected_players",
      grants: [{ ...grant, generation: 99 }],
      ...at(relic),
      ...key(),
    });
    await gm.status(share, 400, { audience: "all_players", grants: [grant], ...at(relic), ...key() });
    await mara.status(share, 404, { audience: "all_players", grants: [], ...at(relic), ...key() });
    const shared = await gm.command<Template>(share, {
      audience: "selected_players",
      grants: [grant],
      ...at(relic),
    });
    expect(shared).toMatchObject({
      audience: "selected_players",
      grants: [grant],
      revision: 2,
      contentRevision: 1,
    });
    expect(await tam.json(`GET ${items}/${relic.templateId}`)).toMatchObject({
      content: { name: "Drowned relic" },
      grants: [],
    });
    await mara.status(`GET ${items}/${relic.templateId}`, 404);
    expect((await offers(mara)).map(({ label }) => label)).not.toContain("Drowned relic");

    await phase("Preview as a player");
    const preview = `POST ${table.path}/item-template-preview` as const;
    const seenBy = async (userId: string) =>
      (await gm.json<Page>(preview, { targetUserId: userId })).templates
        .map(({ content }) => content.name)
        .sort();
    expect(await seenBy(tam.actorId)).toEqual([
      "Broken lantern",
      "Drowned relic",
      "Silver blade",
      "Waterlogged",
    ]);
    expect(await seenBy(mara.actorId)).toEqual(["Broken lantern", "Silver blade", "Waterlogged"]);
    await gm.status(preview, 404, { targetUserId: gm.actorId });
    await mara.status(preview, 403, { targetUserId: tam.actorId });

    await phase("A player who comes back is not named any more");
    await table.remove(gm, tam.actorId);
    await tam.status(`GET ${items}/${lantern.templateId}`, 404);
    await table.join(tam);
    await tam.status(`GET ${items}/${relic.templateId}`, 404);
    expect(curse.status).toBe("active");
  },
  { usesFixture: false, timeoutMs: 60_000 },
);

scenario(
  "campaign templates: art of an item, on its copy too",
  async ({ actor, phase, png }) => {
    const gm = await actor("ada", author);
    const mara = await actor("bob", tableScopes);
    const { table } = await tableWithSword(gm);
    await table.join(mara);
    const items = `${table.path}/item-templates` as const;
    const lantern = await gm.command<Template>(
      `POST ${items}`,
      { kind: "item", content: { name: "Lantern" } },
      201,
    );
    const relic = await gm.command<Template>(
      `POST ${items}`,
      { kind: "item", audience: "gm_only", content: { name: "Relic" } },
      201,
    );
    const art = `${items}/${lantern.templateId}/image` as const;
    const picture = async (color: string, template: Revision) => ({
      description: `A ${color} lantern`,
      contentType: "image/png",
      dataBase64: await png(color),
      ...at(template),
    });

    await phase("Set");
    const upload = { ...(await picture("#e0b040", lantern)), ...key() };
    const first = await gm.json<ImageState>(`PUT ${art}`, upload);
    expect(first).toMatchObject({ image: { description: "A #e0b040 lantern", width: 48, height: 32 } });
    expect(await gm.json(`PUT ${art}`, upload)).toEqual(first);
    const withArt = await mara.json<Template>(`GET ${items}/${lantern.templateId}`);
    expect(withArt).toMatchObject({
      revision: 2,
      contentRevision: 2,
      image: { fileId: first.image!.fileId },
    });
    expect(await mara.json(`GET ${art}`)).toMatchObject({ image: { fileId: first.image!.fileId } });
    await mara.status(`PUT ${art}`, 403, { ...(await picture("#000000", withArt)), ...key() });
    await gm.status(`PUT ${art}`, 409, { ...(await picture("#000000", lantern)), ...key() });

    await phase("Download");
    expect((await mara.download(`GET ${art}/${first.image!.fileId}`)).contentType).toContain("image/png");
    expect(
      (await sharp((await mara.download(`GET ${art}/${first.image!.fileId}/thumbnail`)).bytes).metadata())
        .format,
    ).toBe("webp");
    await gm.command(`PUT ${items}/${relic.templateId}/image`, await picture("#101010", relic));
    await mara.status(`GET ${items}/${relic.templateId}/image`, 404);

    await phase("A copy keeps the art it was placed with");
    const hero = await table.create("Mara", [mara.actorId]);
    const sheet = `/characters/${hero.characterId}` as const;
    const { templates } = await mara.json<{ templates: Array<{ source?: { kind: string } }> }>(
      `GET ${sheet}/templates`,
    );
    const source = templates.find((offer) => offer.source?.kind === "campaign")!.source!;
    const entryId = randomUUID();
    await mara.command(`POST ${sheet}/entries`, {
      entryId,
      slotId: "inventory",
      templateId: null,
      source,
      expectedRevision: hero.revision,
    });
    expect(await mara.json(`GET ${sheet}/entries/${entryId}/image`)).toMatchObject({
      image: { fileId: first.image!.fileId },
    });
    const removed = await gm.command<ImageState>(`DELETE ${art}`, at(withArt));
    expect(removed.image).toBeNull();
    await gm.status(`GET ${art}/${first.image!.fileId}`, 404);
    expect(
      (await mara.download(`GET ${sheet}/entries/${entryId}/image/${first.image!.fileId}`)).contentType,
    ).toContain("image/png");
  },
  { usesFixture: false },
);

scenario("campaign templates: players suggest and GMs decide", async ({ actor, phase, png, versionId }) => {
  const gm = await actor("ada", tableScopes);
  const mara = await actor("bob", tableScopes);
  const tam = await actor("cara", tableScopes);
  const stranger = await actor("dan", tableScopes);
  const table = await openTable(gm, versionId, "Salt Coast");
  await table.join(mara);
  await table.join(tam);
  const proposals = `${table.path}/item-proposals` as const;
  const suggest = (who: ScenarioActor, name: string) =>
    who.command<Proposal>(`POST ${proposals}`, { kind: "item", content: { name } }, 201);
  const on = (proposal: Revision) => ({ expectedProposalRevision: proposal.revision });

  await phase("Suggest");
  const request = { kind: "item", content: { name: "Eel cloak", notes: "Slick." }, ...key() };
  const cloak = await mara.json<Proposal>(`POST ${proposals}`, request, 201);
  expect(cloak).toMatchObject({
    submitterId: mara.actorId,
    status: "pending",
    revision: 1,
    content: { name: "Eel cloak", notes: "Slick." },
    decision: null,
    approvedTemplateId: null,
  });
  expect(cloak).not.toHaveProperty("eligibility");
  expect(await mara.json(`POST ${proposals}`, request, 201)).toEqual(cloak);
  await gm.status(`POST ${proposals}`, 403, { kind: "item", content: { name: "Mine" }, ...key() });
  await stranger.status(`POST ${proposals}`, 404, { kind: "item", content: { name: "Mine" }, ...key() });
  const rope = await suggest(tam, "Long rope");
  await tam.status(`GET ${proposals}/${cloak.proposalId}`, 404);
  expect(await gm.json(`GET ${proposals}/${cloak.proposalId}`)).toMatchObject({
    eligibility: { canApprove: true, reason: null },
  });
  type Page = { proposals: Proposal[]; nextCursor: string | null };
  const listed = async (who: ScenarioActor, query = "") =>
    (await who.json<Page>(`GET ${proposals}${query}`)).proposals.map(({ content }) => content.name).sort();
  expect(await listed(gm)).toEqual(["Eel cloak", "Long rope"]);
  expect(await listed(tam)).toEqual(["Long rope"]);

  await phase("Add a picture");
  const art = `${proposals}/${cloak.proposalId}/image` as const;
  const picture = async (expectedImageRevision: number) => ({
    description: "The cloak",
    contentType: "image/png",
    dataBase64: await png("#224466"),
    expectedImageRevision,
    ...on(cloak),
  });
  const shown = await mara.command<ImageState>(`PUT ${art}`, await picture(0));
  expect(shown).toMatchObject({ revision: 1, image: { description: "The cloak" } });
  await gm.status(`PUT ${art}`, 403, { ...(await picture(1)), ...key() });
  await tam.status(`GET ${art}`, 404);
  expect((await gm.download(`GET ${art}/${shown.image!.fileId}`)).contentType).toContain("image/png");
  await gm.download(`GET ${art}/${shown.image!.fileId}/thumbnail`);

  await phase("Approve");
  const illustrated = await mara.json<Proposal>(`GET ${proposals}/${cloak.proposalId}`);
  expect(illustrated).toMatchObject({ imageRevision: 1, image: { fileId: shown.image!.fileId } });
  const approve = `POST ${proposals}/${cloak.proposalId}/approve` as const;
  await mara.status(approve, 403, { ...on(illustrated), ...key() });
  // The GM decides about the picture that they saw.
  await gm.status(approve, 409, { ...on(illustrated), ...key() });
  const approving = { ...on(illustrated), expectedImageRevision: 1, ...key() };
  const decided = await gm.json<{ proposal: Proposal; template: Template }>(approve, approving);
  expect(decided.proposal).toMatchObject({
    status: "approved",
    decision: { actorId: gm.actorId, reason: null },
    approvedTemplateId: decided.template.templateId,
  });
  expect(decided.template).toMatchObject({
    audience: "all_players",
    content: { name: "Eel cloak", notes: "Slick." },
    image: { fileId: shown.image!.fileId },
  });
  expect((await gm.json<{ template: Template }>(approve, approving)).template).toEqual(decided.template);
  expect(await tam.json<{ templates: Template[] }>(`GET ${table.path}/item-templates`)).toMatchObject({
    templates: [{ content: { name: "Eel cloak" } }],
  });
  await gm.status(approve, 409, { ...on(decided.proposal), expectedImageRevision: 1, ...key() });
  await mara.status(`DELETE ${art}`, 409, { ...on(decided.proposal), expectedImageRevision: 1, ...key() });

  await phase("Reject");
  const refused = await gm.command<{ proposal: Proposal; template: null }>(
    `POST ${proposals}/${rope.proposalId}/reject`,
    { reason: "You have one.", ...on(rope) },
  );
  expect(refused).toMatchObject({
    template: null,
    proposal: { status: "rejected", decision: { reason: "You have one." } },
  });
  expect(await tam.json(`GET ${proposals}/${rope.proposalId}`)).toMatchObject({
    status: "rejected",
    decision: { reason: "You have one." },
  });
  expect(await listed(gm, "?status=pending")).toEqual([]);

  await phase("Remove a picture, and a player who left");
  const hat = await suggest(tam, "Straw hat");
  const hatArt = `${proposals}/${hat.proposalId}/image` as const;
  const worn = await tam.command<ImageState>(`PUT ${hatArt}`, { ...(await picture(0)), ...on(hat) });
  const bare = await tam.command<ImageState>(`DELETE ${hatArt}`, {
    expectedImageRevision: worn.revision,
    ...on(await tam.json<Proposal>(`GET ${proposals}/${hat.proposalId}`)),
  });
  expect(bare).toMatchObject({ revision: 2, image: null });
  await table.remove(gm, tam.actorId);
  expect(await gm.json(`GET ${proposals}/${hat.proposalId}`)).toMatchObject({
    eligibility: { canApprove: false, reason: "submitter_inactive" },
  });
  await table.join(tam);
  await tam.status(`GET ${proposals}/${hat.proposalId}`, 404);
});
