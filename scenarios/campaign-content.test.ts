import { randomUUID } from "node:crypto";

import { expect } from "vitest";

import { openTable, tableScopes } from "./campaign.ts";
import type { Revision } from "./publish.ts";
import { scenario, type WriteRequest } from "./runner.ts";

/** Notes of a campaign through public API v1: who reads them, sharing, hiding and previewing as a player. */
type Summary = Revision & {
  contentId: string;
  creatorId: string;
  audience: string;
  title: string;
  tags: string[];
  accessRevision: number;
  status: string;
};
type Note = Summary & { body: string; deletedAt: string | null; grantedUserIds?: string[] };
type Page = { content: Summary[]; nextCursor: string | null };
const key = () => ({ idempotencyKey: randomUUID() });

scenario("campaign content: each audience reads its own notes", async ({ actor, phase, versionId }) => {
  const gm = await actor("ada", tableScopes);
  const second = await actor("bob", tableScopes);
  const mara = await actor("cara", tableScopes);
  const tam = await actor("dan", tableScopes);
  const stranger = await actor("eve", tableScopes);
  const table = await openTable(gm, versionId, "River Keep");
  for (const [who, role] of [
    [second, "co_gm"],
    [mara, "player"],
    [tam, "player"],
  ] as const)
    await table.join(who, role);
  const notes = `${table.path}/content` as const;
  const write = (who: typeof gm, body: object) => who.command<Note>(`POST ${notes}`, body, 201);

  await phase("Write");
  const request = {
    title: "The bridge",
    body: "It is out.",
    tags: ["lore", "river"],
    audience: "all_players",
    ...key(),
  };
  const open = await gm.json<Note>(`POST ${notes}`, request, 201);
  expect(open).toMatchObject({
    creatorId: gm.actorId,
    title: "The bridge",
    body: "It is out.",
    tags: ["lore", "river"],
    audience: "all_players",
    revision: 1,
    accessRevision: 1,
    status: "active",
    deletedAt: null,
  });
  expect(await gm.json(`POST ${notes}`, request, 201)).toEqual(open);
  const secret = await write(gm, { title: "The traitor" });
  const letter = await write(gm, {
    title: "A letter",
    audience: "selected_players",
    grantedUserIds: [mara.actorId],
  });
  const diary = await write(mara, { title: "Dear diary" });
  // A GM's note starts with the GMs, a player's with the player.
  expect([secret.audience, diary.audience]).toEqual(["gm_only", "owner_only"]);
  expect(letter.grantedUserIds).toEqual([mara.actorId]);
  await mara.status(`POST ${notes}`, 400, { title: "For all", audience: "all_players", ...key() });
  await gm.status(`POST ${notes}`, 400, {
    title: "Lost",
    audience: "selected_players",
    grantedUserIds: [stranger.actorId],
    ...key(),
  });
  await stranger.status(`POST ${notes}`, 404, { title: "Mine", ...key() });

  await phase("Read");
  const titles = async (who: typeof gm) =>
    (await who.json<Page>(`GET ${notes}`)).content.map(({ title }) => title).sort();
  expect(await titles(gm)).toEqual(["A letter", "The bridge", "The traitor"]);
  expect(await titles(second)).toEqual(["A letter", "The bridge", "The traitor"]);
  expect(await titles(mara)).toEqual(["A letter", "Dear diary", "The bridge"]);
  expect(await titles(tam)).toEqual(["The bridge"]);
  await stranger.status(`GET ${notes}`, 404);
  const readers: Array<[Note, Array<typeof gm>]> = [
    [open, [gm, second, mara, tam]],
    [secret, [gm, second]],
    [letter, [gm, second, mara]],
    [diary, [mara]],
  ];
  for (const [note, may] of readers) {
    for (const who of [gm, second, mara, tam, stranger])
      await who.status(`GET /content/${note.contentId}`, may.includes(who) ? 200 : 404);
  }
  // Who else may read it is for GMs and the writer to know.
  expect(await mara.json<Note>(`GET /content/${letter.contentId}`)).not.toHaveProperty("grantedUserIds");
  const first = await gm.json<Page>(`GET ${notes}?limit=2`);
  const rest = await gm.json<Page>(`GET ${notes}?limit=2&cursor=${first.nextCursor}`);
  expect([...first.content, ...rest.content].map(({ title }) => title)).toEqual([
    "A letter",
    "The traitor",
    "The bridge",
  ]);

  await phase("Preview as a player");
  const preview = `POST ${table.path}/content-preview` as const;
  type Preview = { content: Summary[] | Note };
  const listed = await gm.json<{ content: Summary[] }>(preview, { targetUserId: tam.actorId });
  expect(listed.content.map(({ title }) => title)).toEqual(["The bridge"]);
  // A player's own notes stay theirs in a preview too (decision W31).
  expect(
    (await second.json<{ content: Summary[] }>(preview, { targetUserId: mara.actorId })).content
      .map(({ title }) => title)
      .sort(),
  ).toEqual(["A letter", "The bridge"]);
  await second.status(preview, 404, { targetUserId: mara.actorId, contentId: diary.contentId });
  expect(
    await gm.json<Preview>(preview, { targetUserId: tam.actorId, contentId: open.contentId }),
  ).toMatchObject({ content: { body: "It is out." } });
  await gm.status(preview, 404, { targetUserId: tam.actorId, contentId: letter.contentId });
  await gm.status(preview, 404, { targetUserId: stranger.actorId });
  await mara.status(preview, 403, { targetUserId: tam.actorId });
  await stranger.status(preview, 404, { targetUserId: tam.actorId });
});

scenario("campaign content: edit, share, hide and recover", async ({ actor, phase, versionId }) => {
  const gm = await actor("ada", tableScopes);
  const mara = await actor("bob", tableScopes);
  const tam = await actor("cara", tableScopes);
  const table = await openTable(gm, versionId, "Salt Coast");
  await table.join(mara);
  await table.join(tam);
  const notes = `${table.path}/content` as const;
  const at = (note: Revision) => ({ expectedContentRevision: note.revision });
  let note = await gm.command<Note>(
    `POST ${notes}`,
    { title: "A map", body: "X marks it.", audience: "gm_only" },
    201,
  );
  const path = `/content/${note.contentId}` as const;

  await phase("Edit");
  const before = note;
  note = await gm.command<Note>(`PATCH ${path}`, { body: "Dig here.", ...at(note) });
  expect(note).toMatchObject({ title: "A map", body: "Dig here.", revision: 2, accessRevision: 1 });
  expect(await gm.refused(`PATCH ${path}`, 409, { title: "Late", ...at(before), ...key() })).toMatchObject({
    latestRevision: 2,
  });
  await gm.status(`PATCH ${path}`, 400, { ...at(note), ...key() });
  await mara.status(`PATCH ${path}`, 404, { title: "Mine", ...at(note), ...key() });

  await phase("Share with some and then with all");
  note = await gm.command<Note>(`PATCH ${path}`, { audience: "selected_players", ...at(note) });
  expect(note).toMatchObject({ audience: "selected_players", accessRevision: 2, grantedUserIds: [] });
  await mara.status(`GET ${path}`, 404);
  note = await gm.command<Note>(`POST ${path}/grants`, { grantedUserIds: [mara.actorId], ...at(note) });
  expect(note.grantedUserIds).toEqual([mara.actorId]);
  await mara.status(`GET ${path}`, 200);
  await tam.status(`GET ${path}`, 404);
  note = await gm.command<Note>(`POST ${path}/grants`, { grantedUserIds: [tam.actorId], ...at(note) });
  await mara.status(`GET ${path}`, 404);
  await tam.status(`GET ${path}`, 200);
  await gm.status(`POST ${path}/grants`, 400, { grantedUserIds: [randomUUID()], ...at(note), ...key() });
  await tam.status(`POST ${path}/grants`, 403, { grantedUserIds: [mara.actorId], ...at(note), ...key() });
  await tam.status(`PATCH ${path}`, 403, { title: "Mine", ...at(note), ...key() });
  note = await gm.command<Note>(`PATCH ${path}`, { audience: "all_players", ...at(note) });
  await mara.status(`GET ${path}`, 200);

  await phase("A reader who comes back has to be named again");
  const letter = await gm.command<Note>(
    `POST ${notes}`,
    { title: "A letter", audience: "selected_players", grantedUserIds: [tam.actorId] },
    201,
  );
  await table.remove(gm, tam.actorId);
  await tam.status(`GET /content/${letter.contentId}`, 404);
  await table.join(tam);
  await tam.status(`GET /content/${letter.contentId}`, 404);
  await tam.status(`GET ${path}`, 200);

  await phase("Hide and recover");
  const hidden = await gm.command<Note>(`DELETE ${path}`, at(note));
  expect(hidden).toMatchObject({
    status: "deleted",
    deletedAt: expect.any(String),
    revision: note.revision + 1,
  });
  await gm.status(`GET ${path}`, 404);
  await mara.status(`GET ${path}`, 404);
  const deleted = async (who: typeof gm) =>
    (await who.json<Page>(`GET ${notes}?status=deleted`)).content.map(({ title }) => title);
  expect(await deleted(gm)).toEqual(["A map"]);
  expect(await deleted(mara)).toEqual([]);
  expect((await mara.json<Page>(`GET ${notes}`)).content).toEqual([]);
  // What a hidden note did is hidden too.
  type Feed = { events: Array<{ sourceContentId: string | null }> };
  const mentions = async (who: typeof gm) =>
    (await who.json<Feed>(`GET ${table.path}/activity`)).events.filter(
      ({ sourceContentId }) => sourceContentId === note.contentId,
    ).length;
  expect(await mentions(mara)).toBe(0);
  await mara.status(`POST ${path}/recover`, 404, { ...at(hidden), ...key() });
  const back = await gm.command<Note>(`POST ${path}/recover`, at(hidden));
  expect(back).toMatchObject({ status: "active", deletedAt: null, body: "Dig here." });
  await gm.status(`POST ${path}/recover`, 409, { ...at(back), ...key() });
  await mara.status(`GET ${path}`, 200);
  expect(await mentions(mara)).toBeGreaterThan(0);

  await phase("A player's own note is theirs alone");
  const diary = await mara.command<Note>(`POST ${notes}`, { title: "Dear diary", body: "Day one." }, 201);
  const mine = `/content/${diary.contentId}` as const;
  const attempts: Array<[WriteRequest, object]> = [
    [`PATCH ${mine}`, { title: "Read" }],
    [`DELETE ${mine}`, {}],
    [`POST ${mine}/grants`, { grantedUserIds: [] }],
  ];
  for (const [line, body] of attempts) await gm.status(line, 404, { ...body, ...at(diary), ...key() });
  const edited = await mara.command<Note>(`PATCH ${mine}`, { body: "Day two.", tags: ["me"], ...at(diary) });
  expect(edited).toMatchObject({ body: "Day two.", tags: ["me"] });
  const thrown = await mara.command<Note>(`DELETE ${mine}`, at(edited));
  expect(await deleted(mara)).toEqual(["Dear diary"]);
  expect(await deleted(gm)).toEqual([]);
  await mara.command(`POST ${mine}/recover`, at(thrown));
});
