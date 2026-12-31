import { randomUUID } from "node:crypto";

import sharp from "sharp";
import { expect } from "vitest";

import { openTable, tableScopes } from "./campaign.ts";
import { type ScenarioActor, scenario, type WriteRequest } from "./runner.ts";

/** A GM draws on a map, and a paired screen without an account shows what is revealed and nothing else. */
type Token = {
  tokenId: string;
  label: string;
  x: number;
  y: number;
  size: number;
  visible: boolean;
  imageFileId: string | null;
};
type Stroke = { mode: "reveal" | "conceal"; runs: Array<{ x: number; y: number; r: number }> };
type Changed = {
  sceneId: string;
  campaignId: string;
  revision: number;
  backgroundFileId: string;
  tokens: Token[];
};
type Scene = Changed & { fog: Stroke[] };
type Page = {
  scenes: Array<{ sceneId: string; backgroundFileId: string; revision: number }>;
  nextCursor: string | null;
};
type Shown = {
  tokenId: string;
  label: string;
  x: number;
  y: number;
  size: number;
  imageUrl: `/${string}` | null;
};
type Projection = {
  sceneId: string;
  sceneRevision: number;
  imageRevision: number;
  imageUrl: `/${string}`;
  tokens: Shown[];
};
type Paired = { displayId: string; secret: string };
type Displays = {
  displays: Array<{ displayId: string; campaignId: string; revokedAt: string | null; createdAt: string }>;
};

const key = () => ({ idempotencyKey: randomUUID() });
const at = (scene: Changed) => ({ expectedSceneRevision: scene.revision, ...key() });
const stroke = (mode: Stroke["mode"], ...runs: Stroke["runs"]) => ({ op: { mode, runs } });
/** Covers the left half of a scene and nothing else. */
const LEFT = { x: 0, y: 0.5, r: 0.5 };
const EVERYTHING = { x: 0.5, y: 0.5, r: 1 };

/** A map of two halves in a color each, so that a pixel says where it is from. */
async function twoHalves(left: string, right: string): Promise<string> {
  const half = await sharp({ create: { width: 200, height: 200, channels: 3, background: left } })
    .png()
    .toBuffer();
  const map = await sharp({ create: { width: 400, height: 200, channels: 3, background: right } })
    .composite([{ input: half, left: 0, top: 0 }])
    .png()
    .toBuffer();
  return map.toString("base64");
}

const NAMES: Record<string, string> = { "1,0,0": "red", "0,0,1": "blue", "0,0,0": "black" };
/** Reads the color of a picture at a point; a format that loses detail may be off by a little. */
async function colorsOf(bytes: Buffer) {
  const { data, info } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return (x: number, y: number): string => {
    const start = (Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * info.channels;
    const [red, green, blue] = data.subarray(start, start + 3) as unknown as [number, number, number];
    const [r, g, b] = [red, green, blue].map((value) => (value > 200 ? 1 : value < 30 ? 0 : 9));
    return NAMES[`${r},${g},${b}`] ?? `rgb(${red}, ${green}, ${blue})`;
  };
}

async function uploads(gm: ScenarioActor, path: `/${string}`) {
  return async (name: string, dataBase64: string) =>
    (
      await gm.command<{ fileId: string }>(
        `POST ${path}/images`,
        { name, contentType: "image/png", dataBase64 },
        201,
      )
    ).fileId;
}

/** What a command answers: everything but the fog (decision W33). */
const withoutFog = ({ fog: _fog, ...scene }: Scene): Changed => scene;

scenario(
  "scenes: a library of maps with fog and tokens, for GMs",
  async ({ actor, phase, png, versionId }) => {
    const gm = await actor("ada", tableScopes);
    const second = await actor("bob", tableScopes);
    const player = await actor("cara", tableScopes);
    const stranger = await actor("dan", tableScopes);
    const table = await openTable(gm, versionId, "River Keep");
    const other = await openTable(gm, versionId, "Salt Coast");
    await table.join(second, "co_gm");
    await table.join(player);
    const upload = await uploads(gm, table.path);
    const yard = await upload("Courtyard", await twoHalves("#ff0000", "#0000ff"));
    const crypt = await upload("Crypt", await png("#112233"));
    const monk = await upload("Monk", await png("#777777"));
    const elsewhere = await (await uploads(gm, other.path))("Coast", await png("#99aacc"));
    const scenes = `${table.path}/scenes` as const;

    await phase("Create and list");
    const creating = { backgroundFileId: yard, ...key() };
    const created = await gm.json<Scene>(`POST ${scenes}`, creating, 201);
    expect(created).toMatchObject({
      campaignId: table.campaignId,
      revision: 1,
      backgroundFileId: yard,
      tokens: [],
    });
    expect(await gm.json(`POST ${scenes}`, creating, 201)).toEqual(created);
    const path = `/scenes/${created.sceneId}` as const;
    expect(await gm.json<Scene>(`GET ${path}`)).toEqual({ ...withoutFog(created), fog: [] });
    await gm.status(`POST ${scenes}`, 404, { backgroundFileId: randomUUID(), ...key() });
    await gm.status(`POST ${scenes}`, 404, { backgroundFileId: elsewhere, ...key() });
    const deeper = await second.command<Scene>(`POST ${scenes}`, { backgroundFileId: crypt }, 201);
    const all = await second.json<Page>(`GET ${scenes}`);
    expect(all.scenes.map(({ sceneId }) => sceneId).sort()).toEqual([created.sceneId, deeper.sceneId].sort());
    const first = await gm.json<Page>(`GET ${scenes}?limit=1`);
    const next = await gm.json<Page>(`GET ${scenes}?limit=1&cursor=${first.nextCursor}`);
    expect([...first.scenes, ...next.scenes]).toEqual(all.scenes);

    await phase("Only GMs");
    await player.status(`GET ${scenes}`, 403);
    await player.status(`POST ${scenes}`, 403, { backgroundFileId: yard, ...key() });
    await stranger.status(`GET ${scenes}`, 404);
    for (const outsider of [player, stranger]) {
      await outsider.status(`GET ${path}`, 404);
      await outsider.status(`PATCH ${path}`, 404, { backgroundFileId: crypt, ...at(created) });
      await outsider.status(`POST ${path}/fog-edits`, 404, { ...stroke("reveal", LEFT), ...at(created) });
    }

    await phase("Fog");
    const revealing = { ...stroke("reveal", LEFT), ...at(created) };
    let scene = await gm.json<Changed>(`POST ${path}/fog-edits`, revealing);
    expect(scene.revision).toBe(2);
    expect(await gm.json(`POST ${path}/fog-edits`, revealing)).toEqual(scene);
    await gm.status(`POST ${path}/fog-edits`, 409, { ...revealing, ...stroke("conceal", LEFT) });
    const late = await second.refused(`POST ${path}/fog-edits`, 409, {
      ...stroke("conceal", LEFT),
      ...at(created),
    });
    expect(late.latestRevision).toBe(2);
    scene = await second.json<Changed>(`POST ${path}/fog-edits`, {
      ...stroke("conceal", { x: 0.1, y: 0.1, r: 0.05 }),
      ...at(scene),
    });
    expect((await gm.json<Scene>(`GET ${path}`)).fog).toEqual([
      { mode: "reveal", runs: [LEFT] },
      { mode: "conceal", runs: [{ x: 0.1, y: 0.1, r: 0.05 }] },
    ]);
    for (const wrong of [
      stroke("reveal"),
      stroke("reveal", { ...LEFT, x: 1.5 }),
      stroke("reveal", { ...LEFT, r: 0 }),
      stroke("reveal", ...Array.from({ length: 513 }, () => LEFT)),
    ])
      await gm.status(`POST ${path}/fog-edits`, 400, { ...wrong, ...at(scene) });

    await phase("Tokens");
    const placing = {
      label: "Brother Silt",
      x: 0.25,
      y: 0.5,
      size: 0.1,
      visible: false,
      imageFileId: monk,
      ...at(scene),
    };
    scene = await gm.json<Changed>(`POST ${path}/tokens`, placing);
    const silt = scene.tokens[0]!;
    expect(silt).toEqual({
      tokenId: expect.any(String),
      label: "Brother Silt",
      x: 0.25,
      y: 0.5,
      size: 0.1,
      visible: false,
      imageFileId: monk,
    });
    expect(await gm.json(`POST ${path}/tokens`, placing)).toEqual(scene);
    scene = await second.json<Changed>(`POST ${path}/tokens`, {
      label: "Mara",
      x: 0.4,
      y: 0.4,
      size: 0.05,
      visible: true,
      imageFileId: null,
      ...at(scene),
    });
    scene = await gm.json<Changed>(`PATCH ${path}/tokens/${silt.tokenId}`, { x: 0.9, y: 1, ...at(scene) });
    expect(scene.tokens.map(({ label, x, y }) => [label, x, y])).toEqual([
      ["Brother Silt", 0.9, 1],
      ["Mara", 0.4, 0.4],
    ]);
    await gm.status(`POST ${path}/tokens`, 404, { ...placing, imageFileId: elsewhere, ...at(scene) });
    await gm.status(`POST ${path}/tokens`, 409, { ...placing, ...at(created) });
    for (const wrong of [{ label: "" }, { label: "   " }, { x: -0.1 }, { size: 0 }, { size: 1.1 }]) {
      await gm.status(`POST ${path}/tokens`, 400, { ...placing, ...wrong, ...at(scene) });
    }
    await gm.status(`PATCH ${path}/tokens/${randomUUID()}`, 404, { x: 0.5, y: 0.5, ...at(scene) });
    await player.status(`PATCH ${path}/tokens/${silt.tokenId}`, 404, { x: 0.5, y: 0.5, ...at(scene) });
    await gm.status(`DELETE ${path}/tokens/${silt.tokenId}`, 409, at(created));

    await phase("Images in use");
    for (const [fileId, name] of [
      [yard, "map"],
      [monk, "token art"],
    ]) {
      const refused = await gm.refused(`DELETE ${table.path}/images/${fileId}`, 409, {
        expectedRevision: 1,
        ...key(),
      });
      expect(refused.message, name).toMatch(/scene/i);
    }
    scene = await gm.json<Changed>(`DELETE ${path}/tokens/${silt.tokenId}`, at(scene));
    expect(scene.tokens.map(({ label }) => label)).toEqual(["Mara"]);
    await gm.status(`DELETE ${path}/tokens/${silt.tokenId}`, 404, at(scene));
    await gm.status(`DELETE ${table.path}/images/${monk}`, 200, { expectedRevision: 1, ...key() });

    await phase("Another background");
    scene = await gm.json<Changed>(`PATCH ${path}`, { backgroundFileId: yard, ...at(scene) });
    expect(scene.tokens).toHaveLength(1);
    expect((await gm.json<Scene>(`GET ${path}`)).fog).toHaveLength(2);
    await gm.status(`PATCH ${path}`, 404, { backgroundFileId: elsewhere, ...at(scene) });
    scene = await gm.json<Changed>(`PATCH ${path}`, { backgroundFileId: crypt, ...at(scene) });
    // What was drawn on the old map does not fit the new one.
    expect(await gm.json<Scene>(`GET ${path}`)).toMatchObject({
      revision: scene.revision,
      backgroundFileId: crypt,
      fog: [],
      tokens: [],
    });
    await gm.status(`DELETE ${table.path}/images/${yard}`, 200, { expectedRevision: 1, ...key() });

    await phase("An archived campaign");
    await gm.command(`POST ${table.path}/archive`, await table.now());
    await gm.status(`POST ${path}/fog-edits`, 409, { ...stroke("reveal", LEFT), ...at(scene) });
    await gm.status(`POST ${scenes}`, 409, { backgroundFileId: crypt, ...key() });
  },
  { timeoutMs: 60_000 },
);

scenario(
  "displays: a paired screen shows what is revealed, and nothing else",
  async ({ actor, display, phase, png, versionId }) => {
    const gm = await actor("ada", tableScopes);
    const player = await actor("bob", tableScopes);
    const table = await openTable(gm, versionId, "River Keep");
    const other = await openTable(gm, versionId, "Salt Coast");
    await table.join(player);
    const upload = await uploads(gm, table.path);
    const yard = await upload("Courtyard", await twoHalves("#ff0000", "#0000ff"));
    const monk = await upload("Monk", await png("#ff0000"));
    let scene = await gm.command<Changed>(`POST ${table.path}/scenes`, { backgroundFileId: yard }, 201);
    const edit = async (line: WriteRequest, payload: object = {}) => {
      scene = await gm.json<Changed>(line, { ...payload, ...at(scene) });
      return scene;
    };
    const path = `/scenes/${scene.sceneId}` as const;
    const place = async (label: string, x: number, visible: boolean) => {
      const { tokens } = await edit(`POST ${path}/tokens`, {
        label,
        x,
        y: 0.5,
        size: 0.1,
        visible,
        imageFileId: monk,
      });
      return tokens.find((token) => token.label === label)!.tokenId;
    };

    await phase("Pair");
    const codeOf = async (campaign: string) =>
      (await gm.json<{ code: string }>(`POST /campaigns/${campaign}/display-codes`, {}, 201)).code;
    const redeem = (code: string) => display().json<Paired>("POST /displays/redeem", { code });
    await player.status(`POST ${table.path}/display-codes`, 403, {});
    const code = await codeOf(table.campaignId);
    expect(code).toMatch(/^[A-Z0-9]{8}$/);
    const { displayId, secret } = await redeem(code);
    await display().status("POST /displays/redeem", 404, { code });
    await display().status("POST /displays/redeem", 404, { code: "ZZZZZZZZ" });
    const known = await gm.json<Displays>(`GET ${table.path}/display-credentials`);
    expect(known.displays).toEqual([
      { displayId, campaignId: table.campaignId, revokedAt: null, createdAt: expect.any(String) },
    ]);
    await player.status(`GET ${table.path}/display-credentials`, 403);
    for (let live = 0; live < 5; live += 1) await codeOf(table.campaignId);
    await gm.status(`POST ${table.path}/display-codes`, 409, {});

    await phase("Watch");
    const screen = display(secret);
    const shown = `/displays/${displayId}/scenes/${scene.sceneId}` as const;
    const stream = await screen.events(`${shown}/events`);
    const see = () =>
      stream.find<Projection>("scene", ({ sceneRevision }) => sceneRevision === scene.revision);
    expect(await see()).toMatchObject({ sceneId: scene.sceneId, imageRevision: 1, tokens: [] });
    const silt = await place("Brother Silt", 0.25, true);
    // It stands in the fog.
    expect((await see()).tokens).toEqual([]);
    await edit(`POST ${path}/fog-edits`, stroke("reveal", LEFT));
    const revealed = await see();
    expect(revealed.imageRevision).toBe(2);
    expect(revealed.tokens).toEqual([
      {
        tokenId: silt,
        label: "Brother Silt",
        x: 0.25,
        y: 0.5,
        size: 0.1,
        imageUrl: expect.stringContaining(`${shown}/tokens/${silt}/image`),
      },
    ]);
    await edit(`PATCH ${path}/tokens/${silt}`, { x: 0.3, y: 0.5 });
    const moved = await see();
    // The map stays the same while only tokens move, and so does the art.
    expect(moved).toEqual({
      ...revealed,
      sceneRevision: scene.revision,
      tokens: [{ ...revealed.tokens[0]!, x: 0.3 }],
    });
    const eel = await place("Lurking eel", 0.2, false);
    const guard = await place("Guard in the dark", 0.9, true);
    expect((await see()).tokens.map(({ label }) => label)).toEqual(["Brother Silt"]);

    await phase("Pictures");
    const map = await screen.download(`GET ${moved.imageUrl}`);
    expect(map.contentType).toContain("image/webp");
    const color = await colorsOf(map.bytes);
    expect([color(0.05, 0.5), color(0.3, 0.5), color(0.75, 0.5), color(0.4, 0.95), color(0.9, 0.1)]).toEqual([
      "red",
      "red",
      "black",
      "black",
      "black",
    ]);
    const art = await screen.download(`GET ${moved.tokens[0]!.imageUrl!}`);
    expect((await colorsOf(art.bytes))(0.5, 0.5)).toBe("red");
    const artOf = (tokenId: string) =>
      `GET ${moved.tokens[0]!.imageUrl!.replace(silt, tokenId)}` as `GET /${string}`;
    for (const hidden of [eel, guard, randomUUID()]) await screen.status(artOf(hidden), 404);
    await screen.status(`GET ${moved.imageUrl.replace("rev=2", "rev=1")}` as `GET /${string}`, 404);
    for (const stranger of [display(), display("wrong"), display(`${secret}x`)]) {
      await stranger.status(`GET ${moved.imageUrl}`, 404);
      await stranger.status(artOf(silt), 404);
      await stranger.status(`GET ${shown}/events`, 404);
    }

    await phase("Conceal again");
    await edit(`POST ${path}/fog-edits`, stroke("conceal", { x: 0.3, y: 0.5, r: 0.1 }));
    const covered = await see();
    expect(covered.tokens).toEqual([]);
    await screen.status(artOf(silt), 404);
    const [dark, still] = [
      await colorsOf((await screen.download(`GET ${covered.imageUrl}`)).bytes),
      0.05,
    ] as const;
    expect([dark(0.3, 0.5), dark(still, 0.5)]).toEqual(["black", "red"]);
    await edit(`POST ${path}/fog-edits`, stroke("reveal", EVERYTHING));
    const open = await see();
    expect(open.tokens.map(({ label }) => label).sort()).toEqual(["Brother Silt", "Guard in the dark"]);
    const bright = await colorsOf((await screen.download(`GET ${open.imageUrl}`)).bytes);
    expect([bright(0.01, 0.01), bright(0.99, 0.99)]).toEqual(["red", "blue"]);

    await phase("Only this campaign");
    const coast = await (await uploads(gm, other.path))("Coast", await png("#99aacc"));
    const away = await gm.command<Changed>(`POST ${other.path}/scenes`, { backgroundFileId: coast }, 201);
    await screen.status(`GET /displays/${displayId}/scenes/${away.sceneId}/events`, 404);
    await screen.status(`GET /displays/${displayId}/scenes/${away.sceneId}/image?rev=1`, 404);

    await phase("Revoke");
    await gm.status(`POST ${other.path}/displays/${displayId}/revoke`, 404, {});
    await player.status(`POST ${table.path}/displays/${displayId}/revoke`, 403, {});
    expect(await gm.json(`POST ${table.path}/displays/${displayId}/revoke`, {})).toEqual({ displayId });
    await stream.find("revoked");
    await stream.ended();
    await screen.status(`GET ${open.imageUrl}`, 404);
    await screen.status(`GET ${shown}/events`, 404);
    expect((await gm.json<Displays>(`GET ${table.path}/display-credentials`)).displays[0]!.revokedAt).toEqual(
      expect.any(String),
    );
  },
  { timeoutMs: 60_000 },
);
