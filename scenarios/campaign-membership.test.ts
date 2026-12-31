import { randomUUID } from "node:crypto";
import { derivedTemplateDocument } from "@sweetroll/rules/fixtures";
import { expect } from "vitest";
import { type Campaign, type Member, openTable, type Sheet, tableScopes } from "./campaign.ts";
import { publishSystem, type Revision } from "./publish.ts";
import { scenario, type WriteRequest } from "./runner.ts";

/**
 * Who is at a table through public API v1: invitations, roles, leaving, and
 * whose characters these are when they are assigned, claimed, brought and
 * taken home again.
 */
const missing = "00000000-0000-4000-8000-000000000001";
const key = () => ({ idempotencyKey: randomUUID() });

scenario("campaign membership: invite, review, accept and decline", async ({ actor, phase, versionId }) => {
  const gm = await actor("ada", tableScopes);
  const bob = await actor("bob", tableScopes);
  const cara = await actor("cara", tableScopes);
  const table = await openTable(gm, versionId, "River Keep");
  const invitations = `${table.path}/invitations` as const;

  await phase("Issue");
  const before = await table.read();
  const issue = { intendedRole: "player", expectedCampaignRevision: before.revision, ...key() };
  type Issued = {
    invitationId: string;
    token?: string;
    tokenUnavailable?: true;
    status: string;
    invitationRevision: number;
    expiresAt: string;
    intendedRole: string;
    issuedBy: string;
  };
  const issued = await gm.json<Issued & { token: string }>(`POST ${invitations}`, issue, 201);
  expect(issued).toMatchObject({
    status: "pending",
    invitationRevision: 1,
    intendedRole: "player",
    issuedBy: gm.actorId,
    token: expect.stringMatching(/^[\w-]{43}$/),
  });
  expect(Date.parse(issued.expiresAt) - Date.now()).toBeGreaterThan(6 * 24 * 3600 * 1000);
  // The token is told once. A retry of the same request says that it is gone.
  const { token, ...metadata } = issued;
  expect(await gm.json(`POST ${invitations}`, issue, 201)).toEqual({ ...metadata, tokenUnavailable: true });
  expect(await table.read()).toMatchObject({
    revision: before.revision + 1,
    accessRevision: before.accessRevision + 1,
  });
  await bob.status(`POST ${invitations}`, 404, { intendedRole: "player", ...(await table.now()), ...key() });
  const far = new Date(Date.now() + 40 * 24 * 3600 * 1000).toISOString();
  await gm.status(`POST ${invitations}`, 400, {
    intendedRole: "player",
    expiresAt: far,
    ...(await table.now()),
    ...key(),
  });
  await gm.status(`POST ${invitations}`, 400, {
    intendedRole: "player",
    expiresAt: "2020-01-01T00:00:00.000Z",
    ...(await table.now()),
    ...key(),
  });

  await phase("Review");
  const reviewed = await table.review(bob, token);
  expect(reviewed).toMatchObject({
    invitationId: issued.invitationId,
    campaignTitle: "River Keep",
    inviterDisplayName: expect.stringMatching(/^Ada/),
    intendedRole: "player",
    systemVersionId: versionId,
    invitationRevision: 1,
  });
  await bob.status("POST /invitations/review", 404, { token: "not-a-token" });

  await phase("Accept what was reviewed");
  const accept = { ...(await table.answer(bob, token)), ...key() };
  await table.invite();
  // The campaign's access changed after the review.
  await bob.status("POST /invitations/accept", 409, accept);
  const again = { ...(await table.answer(bob, token)), ...key() };
  await bob.status("POST /invitations/accept", 404, { ...again, campaignId: missing, ...key() });
  const joined = await bob.json<{ invitationId: string; membership: Member; membershipGeneration: number }>(
    "POST /invitations/accept",
    again,
  );
  expect(joined).toMatchObject({
    invitationId: issued.invitationId,
    membership: { userId: bob.actorId, role: "player", status: "active" },
  });
  expect(await bob.json("POST /invitations/accept", again)).toEqual(joined);
  expect(await bob.json(`GET ${table.path}`)).toMatchObject({ title: "River Keep" });
  // A used token is as good as none.
  await cara.status("POST /invitations/review", 404, { token });
  await cara.status("POST /invitations/accept", 404, { ...again, ...key() });

  await phase("A member cannot use another invitation");
  const spare = await table.invite("co_gm");
  await bob.status("POST /invitations/accept", 400, { ...(await table.answer(bob, spare.token)), ...key() });

  await phase("Decline");
  const declining = { ...(await table.answer(cara, spare.token)), ...key() };
  expect(await cara.json("POST /invitations/decline", declining)).toEqual({
    invitationId: spare.invitationId,
    campaignId: table.campaignId,
    status: "declined",
  });
  await cara.status("POST /invitations/review", 404, { token: spare.token });
  await cara.status(`GET ${table.path}`, 404);

  await phase("Rotate and revoke");
  const third = await table.invite();
  const rotate = { expectedInvitationRevision: 1, ...(await table.now()), ...key() };
  const rotated = await gm.json<Issued & { token: string }>(
    `POST ${invitations}/${third.invitationId}/rotate`,
    rotate,
  );
  expect(rotated).toMatchObject({
    invitationId: third.invitationId,
    status: "pending",
    invitationRevision: 2,
  });
  expect(rotated.token).not.toBe(third.token);
  expect(await gm.json(`POST ${invitations}/${third.invitationId}/rotate`, rotate)).toMatchObject({
    tokenUnavailable: true,
    invitationRevision: 2,
  });
  await cara.status("POST /invitations/review", 404, { token: third.token });
  await gm.status(`POST ${invitations}/${third.invitationId}/revoke`, 409, {
    expectedInvitationRevision: 1,
    ...(await table.now()),
    ...key(),
  });
  expect(
    await gm.command(`POST ${invitations}/${third.invitationId}/revoke`, {
      expectedInvitationRevision: 2,
      ...(await table.now()),
    }),
  ).toMatchObject({ status: "revoked", invitationRevision: 3 });
  await cara.status("POST /invitations/review", 404, { token: rotated.token });
  await gm.status(`POST ${invitations}/${third.invitationId}/rotate`, 409, {
    expectedInvitationRevision: 3,
    ...(await table.now()),
    ...key(),
  });

  await phase("List");
  type Page = { invitations: Array<{ invitationId: string; status: string }>; nextCursor: string | null };
  const listed = await gm.json<Page>(`GET ${invitations}`);
  expect(listed.invitations.map(({ status }) => status)).toEqual([
    "revoked",
    "declined",
    "pending",
    "accepted",
  ]);
  expect(JSON.stringify(listed)).not.toContain("token");
  const first = await gm.json<Page>(`GET ${invitations}?limit=3`);
  expect(
    (await gm.json<Page>(`GET ${invitations}?limit=3&cursor=${first.nextCursor}`)).invitations.map(
      ({ invitationId }) => invitationId,
    ),
  ).toEqual([issued.invitationId]);
  await bob.status(`GET ${invitations}`, 403);
  await cara.status(`GET ${invitations}`, 404);
});

scenario("campaign membership: roles, removal and leaving", async ({ actor, phase, versionId }) => {
  const gm = await actor("ada", tableScopes);
  const second = await actor("bob", tableScopes);
  const third = await actor("cara", tableScopes);
  const player = await actor("dan", tableScopes);
  const table = await openTable(gm, versionId, "Salt Coast");
  for (const [who, role] of [
    [second, "player"],
    [third, "co_gm"],
    [player, "player"],
  ] as const)
    await table.join(who, role);
  const members = async (who = gm) =>
    (await who.json<{ members: Member[] }>(`GET ${table.path}/members`)).members;
  const roleOf = async (userId: string) => (await members()).find((member) => member.userId === userId);
  const change = async (who: typeof gm, userId: string, role: string, expected = 200) =>
    who.command<Member>(`PATCH ${table.path}/members/${userId}`, { role, ...(await table.now()) }, expected);
  const remove = async (who: typeof gm, userId: string, expected: number) =>
    who.status(`DELETE ${table.path}/members/${userId}`, expected, { ...(await table.now()), ...key() });

  await phase("Roster");
  expect(
    (await members(player)).map(({ displayName, role }) => [displayName?.split("-")[0], role]).sort(),
  ).toEqual([
    ["Ada", "owner"],
    ["Bob", "player"],
    ["Cara", "co_gm"],
    ["Dan", "player"],
  ]);

  await phase("Roles");
  const { revision, accessRevision } = await table.read();
  expect(await change(gm, second.actorId, "co_gm")).toMatchObject({ role: "co_gm", status: "active" });
  expect(await table.read()).toMatchObject({ revision: revision + 1, accessRevision: accessRevision + 1 });
  // Only the owner makes and unmakes co-GMs, and nobody changes the owner.
  await change(third, player.actorId, "co_gm", 403);
  await change(third, second.actorId, "player", 403);
  await change(player, second.actorId, "player", 403);
  await change(gm, gm.actorId, "player", 400);
  await change(gm, missing, "player", 404);

  await phase("Removal");
  await remove(gm, gm.actorId, 400);
  await remove(third, second.actorId, 403);
  await remove(player, second.actorId, 403);
  const { token } = await table.invite();
  const gone = await table.remove(third, player.actorId);
  expect(gone).toMatchObject({ userId: player.actorId, status: "removed" });
  await player.status(`GET ${table.path}`, 404);
  await player.status(`GET ${table.path}/members`, 404);
  expect(await player.json<{ campaigns: Campaign[] }>("GET /campaigns")).toMatchObject({ campaigns: [] });
  expect(await roleOf(player.actorId)).toMatchObject({ status: "removed", displayName: null });

  await phase("Coming back is a new membership");
  const back = await player.command<{ membership: Member; membershipGeneration: number }>(
    "POST /invitations/accept",
    await table.answer(player, token),
  );
  expect(back.membershipGeneration).toBe(back.membership.generation);
  expect(back.membershipGeneration).toBeGreaterThanOrEqual(gone.generation);
  expect(back.membership).toMatchObject({ role: "player", status: "active" });

  await phase("Leaving, also when the campaign is closed");
  await table.remove(player, player.actorId);
  await gm.command(`POST ${table.path}/archive`, await table.now());
  const leave = { ...(await table.now()), ...key() };
  const left = await second.json<Member>(`DELETE ${table.path}/members/${second.actorId}`, leave);
  expect(left.status).toBe("removed");
  await second.status(`GET ${table.path}`, 404);
  await change(gm, third.actorId, "player", 409);
});

scenario("campaign membership: create, assign and claim characters", async ({ actor, phase, versionId }) => {
  const gm = await actor("ada", tableScopes);
  const mara = await actor("bob", tableScopes);
  const tam = await actor("cara", tableScopes);
  const stranger = await actor("dan", tableScopes);
  const table = await openTable(gm, versionId, "Ash Road");
  await table.join(mara);
  await table.join(tam);
  const characters = `${table.path}/characters` as const;
  type Page = {
    characters: Array<{ characterId: string; name: string; controllers: string[]; lifecycle: string }>;
    nextCursor: string | null;
  };
  const listed = async (who: typeof gm) =>
    (await who.json<Page>(`GET ${characters}`)).characters.map(({ name }) => name).sort();
  const claimable = (who: typeof gm) =>
    who.json<{ characters: unknown[] }>(`GET ${table.path}/claimable-characters`);
  /** What every command on a character's place sends. */
  const place = async (sheet: Revision) => ({
    ...(await table.now()),
    expectedCharacterRevision: sheet.revision,
  });

  await phase("Create");
  const create = {
    name: "Silt",
    entityDefinitionId: "character",
    initialValues: { ability: 14 },
    ...(await table.now()),
    ...key(),
  };
  const npc = await gm.json<Sheet>(`POST ${characters}`, create, 201);
  expect(npc).toMatchObject({
    name: "Silt",
    revision: 1,
    ownerId: null,
    values: { ability: 14 },
    campaign: { campaignId: table.campaignId, controllers: [], returnOwnerId: null },
  });
  expect(await gm.json(`POST ${characters}`, create, 201)).toEqual(npc);
  const own = await mara.command<Sheet>(
    `POST ${characters}`,
    { name: "Mara", entityDefinitionId: "character", ...(await table.now()) },
    201,
  );
  expect(own.campaign?.controllers).toEqual([mara.actorId]);
  await mara.status(`POST ${characters}`, 400, {
    name: "Spy",
    entityDefinitionId: "character",
    controllerUserIds: [tam.actorId],
    ...(await table.now()),
    ...key(),
  });
  await gm.status(`POST ${characters}`, 400, {
    name: "Lost",
    entityDefinitionId: "character",
    controllerUserIds: [stranger.actorId],
    ...(await table.now()),
    ...key(),
  });
  await gm.status(`POST ${characters}`, 404, {
    name: "Odd",
    entityDefinitionId: "ghost",
    ...(await table.now()),
    ...key(),
  });
  // Values are refused in one way, wherever the character is made (decision W20).
  await gm.status(`POST ${characters}`, 422, {
    name: "Odd",
    entityDefinitionId: "character",
    initialValues: { ability: 99 },
    ...(await table.now()),
    ...key(),
  });
  await stranger.status(`POST ${characters}`, 404, {
    name: "Mine",
    entityDefinitionId: "character",
    ...(await table.now()),
    ...key(),
  });
  expect(await listed(gm)).toEqual(["Mara", "Silt"]);
  expect(await listed(mara)).toEqual(["Mara"]);
  expect(await listed(tam)).toEqual([]);
  await stranger.status(`GET ${characters}`, 404);
  // A campaign's characters are not among a person's own.
  expect(await mara.json("GET /characters")).toMatchObject({ characters: [] });

  await phase("Players see and play only what they control");
  await tam.status(`GET /characters/${own.characterId}`, 404);
  await mara.status(`GET /characters/${npc.characterId}`, 404);
  expect(await gm.json(`GET /characters/${own.characterId}`)).toEqual(
    await mara.json(`GET /characters/${own.characterId}`),
  );
  await gm.command(`PATCH /characters/${own.characterId}`, {
    command: "rename",
    name: "Mara Flint",
    expectedRevision: 1,
  });
  await mara.command(`POST /characters/${own.characterId}/fields/ability/set`, {
    value: 12,
    expectedRevision: 2,
  });
  await mara.status(`PATCH /characters/${own.characterId}`, 403, {
    command: "archive",
    expectedRevision: 3,
    ...key(),
  });
  await mara.status(`POST /characters/${own.characterId}/ownership-transfer`, 403, {
    toUserId: tam.actorId,
    expectedRevision: 3,
    ...key(),
  });

  await phase("Assign");
  const assign = `POST ${characters}/${npc.characterId}/assign` as const;
  await mara.status(assign, 403, { controllerUserIds: [mara.actorId], ...(await place(npc)), ...key() });
  await gm.status(assign, 400, { controllerUserIds: [stranger.actorId], ...(await place(npc)), ...key() });
  await gm.status(assign, 400, {
    controllerUserIds: [tam.actorId],
    designateClaimants: [tam.actorId],
    ...(await place(npc)),
    ...key(),
  });
  await gm.status(assign, 409, { controllerUserIds: [], ...(await place({ revision: 7 })), ...key() });
  const offered = await gm.command<Sheet>(assign, {
    controllerUserIds: [],
    designateClaimants: [mara.actorId, tam.actorId],
    ...(await place(npc)),
  });
  expect(offered.campaign?.controllers).toEqual([]);
  await gm.status(assign, 409, {
    controllerUserIds: [],
    designateClaimants: [tam.actorId],
    ...(await place(offered)),
    ...key(),
  });
  expect(await claimable(tam)).toEqual({
    characters: [
      { characterId: npc.characterId, name: "Silt", revision: offered.revision, lifecycle: "active" },
    ],
    nextCursor: null,
  });
  await tam.status(`GET /characters/${npc.characterId}`, 404);

  await phase("Claim");
  const claim = `POST ${characters}/${npc.characterId}/claim` as const;
  await tam.status(`POST ${characters}/${own.characterId}/claim`, 404, {
    ...(await place({ revision: 3 })),
    ...key(),
  });
  const archived = await gm.command<Revision>(`PATCH /characters/${npc.characterId}`, {
    command: "archive",
    expectedRevision: offered.revision,
  });
  expect(await claimable(tam)).toMatchObject({ characters: [{ lifecycle: "archived" }] });
  await tam.status(claim, 409, { ...(await place(archived)), ...key() });
  const recovered = await gm.command<Revision>(`PATCH /characters/${npc.characterId}`, {
    command: "recover",
    expectedRevision: archived.revision,
  });
  const claiming = { ...(await place(recovered)), ...key() };
  const claimed = await tam.json<Sheet>(claim, claiming);
  expect(claimed.campaign?.controllers).toEqual([tam.actorId]);
  expect((await tam.json<Sheet>(claim, claiming)).campaign?.controllers).toEqual([tam.actorId]);
  expect(await claimable(tam)).toEqual({ characters: [], nextCursor: null });
  // The other offer stands, and claiming it shares the character.
  const shared = await mara.command<Sheet>(claim, await place(claimed));
  expect(shared.campaign?.controllers.sort()).toEqual([mara.actorId, tam.actorId].sort());

  await phase("A member who leaves loses the character, and the campaign keeps it");
  await table.remove(tam, tam.actorId);
  await tam.status(`GET /characters/${npc.characterId}`, 404);
  await tam.status(`PATCH /characters/${npc.characterId}`, 404, {
    command: "rename",
    name: "Mine",
    expectedRevision: shared.revision,
    ...key(),
  });
  expect((await gm.json<Sheet>(`GET /characters/${npc.characterId}`)).campaign?.controllers).toEqual([
    mara.actorId,
  ]);
});

scenario(
  "campaign membership: bring a character and take it home",
  async ({ actor, phase }) => {
    const gm = await actor("ada", [...tableScopes, "systems:read", "systems:write"]);
    const mara = await actor("bob", tableScopes);
    const tam = await actor("cara", tableScopes);
    const stranger = await actor("dan", tableScopes);
    const { systemId, versionId } = await publishSystem(gm, derivedTemplateDocument());
    await gm.json(`PUT /systems/${systemId}/sharing`, { access: "link" });
    const table = await openTable(gm, versionId, "The Drowned Abbey");
    await table.join(mara);
    await table.join(tam);
    const hero = await mara.command<Revision & { characterId: string }>(
      "POST /characters",
      {
        name: "Mara",
        systemVersionId: versionId,
        entityDefinitionId: "character",
        initialValues: { ability: 10 },
      },
      201,
    );
    const home = `/characters/${hero.characterId}` as const;
    const adopt = `POST ${table.path}/characters/${hero.characterId}/adopt` as const;
    await mara.command(`POST ${home}/actions/check`, { expectedRevision: 1 });
    const bring = async () => ({
      ...(await table.now()),
      expectedCharacterRevision: hero.revision,
      acknowledgedDisclosure: true,
    });

    await phase("Only the owner brings it, knowingly");
    await mara.status(adopt, 400, { ...(await bring()), acknowledgedDisclosure: false, ...key() });
    await tam.status(adopt, 404, { ...(await bring()), ...key() });
    await gm.status(adopt, 404, { ...(await bring()), ...key() });
    await mara.status(adopt, 409, { ...(await bring()), expectedCharacterRevision: 9, ...key() });
    const adopting = { ...(await bring()), ...key() };
    const adopted = await mara.json<Sheet>(adopt, adopting);
    expect(adopted).toMatchObject({
      revision: 2,
      ownerId: null,
      campaign: { campaignId: table.campaignId, controllers: [mara.actorId], returnOwnerId: mara.actorId },
    });
    expect(await mara.json(adopt, adopting)).toEqual(adopted);
    await mara.status(adopt, 409, { ...(await bring()), expectedCharacterRevision: 2, ...key() });
    expect(await mara.json("GET /characters")).toMatchObject({ characters: [] });

    await phase("It is the campaign's while it is there");
    type History = { events: Array<{ rollId: string | null }> };
    const rolls = async (who: typeof gm) =>
      (await who.json<History>(`GET ${home}/activity`)).events.filter(({ rollId }) => rollId !== null).length;
    // What happened before it came stays with the owner.
    expect(await rolls(gm)).toBe(0);
    await gm.command(`POST ${home}/fields/ability/set`, { value: 16, expectedRevision: 2 });
    await mara.command(`POST ${home}/actions/check`, { expectedRevision: 3 });
    await mara.command(`POST ${home}/actions/check`, { expectedRevision: 3 });
    expect(await rolls(gm)).toBe(2);
    const assign = `POST ${table.path}/characters/${hero.characterId}/assign` as const;
    const at = async (revision: number) => ({ ...(await table.now()), expectedCharacterRevision: revision });
    await gm.status(assign, 400, { controllerUserIds: [tam.actorId], ...(await at(3)), ...key() });
    const shared = await gm.command<Sheet>(assign, {
      controllerUserIds: [mara.actorId, tam.actorId],
      ...(await at(3)),
    });
    expect(await tam.json(`GET ${home}`)).toMatchObject({ values: { ability: 16 } });

    await phase("Leaving takes it home");
    await table.remove(mara, mara.actorId);
    const back = await mara.json<Sheet>(`GET ${home}`);
    expect(back).toMatchObject({
      ownerId: mara.actorId,
      campaign: null,
      revision: shared.revision + 1,
      values: { ability: 16 },
    });
    await tam.status(`GET ${home}`, 404);
    await gm.status(`GET ${home}`, 404);
    expect(await mara.json("GET /characters")).toMatchObject({
      characters: [{ characterId: hero.characterId }],
    });
    // The campaign's rolls stay with the campaign.
    expect(await rolls(mara)).toBe(1);
    expect((await gm.command<{ rolls: unknown[] }>(`POST ${table.path}/exports`, {})).rolls).toHaveLength(2);
    await mara.command(`POST ${home}/actions/check`, { expectedRevision: back.revision });

    await phase("An outsider can do none of this");
    const attempts: Array<[WriteRequest, object]> = [
      [`POST ${table.path}/characters/${hero.characterId}/assign`, { controllerUserIds: [] }],
      [`POST ${table.path}/characters/${hero.characterId}/claim`, {}],
      [`POST ${table.path}/characters/${hero.characterId}/adopt`, { acknowledgedDisclosure: true }],
    ];
    for (const [line, body] of attempts)
      await stranger.status(line, 404, { ...body, ...(await at(back.revision)), ...key() });
    await stranger.status(`GET ${table.path}/claimable-characters`, 404);
  },
  { usesFixture: false },
);
