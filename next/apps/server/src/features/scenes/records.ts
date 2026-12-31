import type { FogStroke, Scene, SceneState } from "@sweetroll/contracts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { type After, pageOf } from "../../platform/pages.ts";
import { type Hold, type OpenCampaign, openCampaign } from "../campaigns/records.ts";
import { covers, type Dab, type Point } from "./fog.ts";

// Rows of scenes, their tokens and their fog as plain JSON values.

export type TokenRecord = SceneState["tokens"][number] & {
  /** The revision of the scene that placed it. */
  readonly placed: number;
  /** Whether its middle stands in the open. */
  readonly revealed: boolean;
};

export type SceneRecord = {
  readonly sceneId: string;
  readonly campaignId: string;
  readonly backgroundFileId: string;
  /** The name of that picture. */
  readonly name: string;
  readonly revision: number;
  /** Changes with what a display shows of the map. */
  readonly imageRevision: number;
  /** How many dabs the fog has. */
  readonly dabs: number;
  readonly tokens: readonly TokenRecord[];
};

type SceneRow = {
  id: string;
  campaign_id: string;
  background_id: string;
  name: string;
  revision: number;
  image_revision: number;
  dabs: number;
  tokens: TokenRecord[];
};

const TOKENS = `(SELECT coalesce(json_agg(json_build_object(
    'tokenId', t.id, 'label', t.label, 'x', t.x, 'y', t.y, 'size', t.size, 'visible', t.visible,
    'imageFileId', t.image_id, 'placed', t.placed, 'revealed', t.revealed) ORDER BY t.placed), '[]')
  FROM scene_tokens t WHERE t.scene_id = s.id) AS tokens`;
const NAME = "(SELECT i.name FROM campaign_images i WHERE i.id = s.background_id) AS name";

const toScene = (row: SceneRow): SceneRecord => ({
  sceneId: row.id,
  campaignId: row.campaign_id,
  backgroundFileId: row.background_id,
  name: row.name,
  revision: row.revision,
  imageRevision: row.image_revision,
  dabs: row.dabs,
  tokens: row.tokens,
});

/** A scene as its GMs get it, without the fog. */
export const sceneJson = (scene: SceneRecord): SceneState => ({
  sceneId: scene.sceneId,
  campaignId: scene.campaignId,
  revision: scene.revision,
  backgroundFileId: scene.backgroundFileId,
  name: scene.name,
  tokens: scene.tokens.map(({ placed: _placed, revealed: _revealed, ...token }) => token),
});

export type OpenScene = OpenCampaign & { readonly scene: SceneRecord };

/** The campaign that a scene is in, when the person is a member of it. */
export async function openCampaignOf(
  tx: Queryable,
  principal: Principal,
  sceneId: string,
  hold?: Hold,
): Promise<OpenCampaign | undefined> {
  const { rows } = await tx.query<{ campaign_id: string }>("SELECT campaign_id FROM scenes WHERE id = $1", [
    sceneId,
  ]);
  return rows[0] && openCampaign(tx, principal, rows[0].campaign_id, hold);
}

/** The scene in the campaign it is in, held for a change until the transaction ends. */
export async function holdScene(
  tx: Queryable,
  principal: Principal,
  sceneId: string,
): Promise<OpenScene | undefined> {
  const open = await openCampaignOf(tx, principal, sceneId, "shared");
  if (open === undefined) return undefined;
  // In its own statement, so that the next one reads the tokens as they are
  // after whatever this waited for.
  await tx.query("SELECT 1 FROM scenes WHERE id = $1 FOR UPDATE", [sceneId]);
  const { rows } = await tx.query<SceneRow>(`SELECT s.*, ${NAME}, ${TOKENS} FROM scenes s WHERE s.id = $1`, [
    sceneId,
  ]);
  return rows[0] && { ...open, scene: toScene(rows[0]) };
}

type StrokeRow = { mode: FogStroke["mode"]; xs: number[]; ys: number[]; rs: number[] };

const toStroke = ({ mode, xs, ys, rs }: StrokeRow): FogStroke => ({
  mode,
  runs: xs.map((x, index) => ({ x, y: ys[index] as number, r: rs[index] as number })),
});

/** A scene with its fog, read together. */
export async function readWholeScene(
  tx: Queryable,
  sceneId: string,
): Promise<{ scene: SceneRecord; fog: FogStroke[] } | undefined> {
  const { rows } = await tx.query<SceneRow & { fog: StrokeRow[] }>(
    `SELECT s.*, ${NAME}, ${TOKENS},
       (SELECT coalesce(json_agg(json_build_object('mode', f.mode, 'xs', f.xs, 'ys', f.ys, 'rs', f.rs)
                                 ORDER BY f.revision), '[]')
        FROM scene_fog f WHERE f.scene_id = s.id) AS fog
     FROM scenes s WHERE s.id = $1`,
    [sceneId],
  );
  return rows[0] && { scene: toScene(rows[0]), fog: rows[0].fog.map(toStroke) };
}

export const wholeSceneJson = ({ scene, fog }: { scene: SceneRecord; fog: FogStroke[] }): Scene => ({
  ...sceneJson(scene),
  fog,
});

/** The scenes of a campaign, the newest first. The cursor is the ID of the last one. */
export async function listScenes(tx: Queryable, campaignId: string, { limit, after }: After) {
  const { rows } = await tx.query<Pick<SceneRow, "id" | "background_id" | "name" | "revision">>(
    `SELECT s.id, s.background_id, s.revision, ${NAME} FROM scenes s
     WHERE s.campaign_id = $1
       AND ($2::uuid IS NULL OR (s.created_at, s.id) <
            (SELECT l.created_at, l.id FROM scenes l WHERE l.id = $2 AND l.campaign_id = $1))
     ORDER BY s.created_at DESC, s.id DESC LIMIT $3`,
    [campaignId, after?.[0] ?? null, limit + 1],
  );
  return pageOf(
    rows,
    limit,
    (row) => ({
      sceneId: row.id,
      backgroundFileId: row.background_id,
      name: row.name,
      revision: row.revision,
    }),
    (row) => [row.id],
  );
}

/** Whether a point is revealed: PostgreSQL finds the dabs near it, and the latest that covers it decides. */
export async function isRevealed(tx: Queryable, sceneId: string, { x, y }: Point): Promise<boolean> {
  const { rows } = await tx.query<Dab & Pick<FogStroke, "mode">>(
    `SELECT f.mode, d.x, d.y, d.r FROM scene_fog f, unnest(f.xs, f.ys, f.rs) AS d(x, y, r)
     WHERE f.scene_id = $1 AND abs(d.x - $2) <= d.r AND abs(d.y - $3) <= d.r
     ORDER BY f.revision DESC`,
    [sceneId, x, y],
  );
  return rows.find((dab) => covers(dab, { x, y }))?.mode === "reveal";
}

/** The name of a picture of the campaign, when there is such a picture. */
export async function imageName(
  tx: Queryable,
  campaignId: string,
  fileId: string,
): Promise<string | undefined> {
  const { rows } = await tx.query<{ name: string }>(
    "SELECT name FROM campaign_images WHERE id = $1 AND campaign_id = $2",
    [fileId, campaignId],
  );
  return rows[0]?.name;
}

/** Sets the scene that the displays of a campaign show. */
export async function saveShownScene(
  tx: Queryable,
  campaignId: string,
  sceneId: string | null,
): Promise<void> {
  if (sceneId === null) {
    await tx.query("DELETE FROM shown_scenes WHERE campaign_id = $1", [campaignId]);
    return;
  }
  await tx.query(
    `INSERT INTO shown_scenes (campaign_id, scene_id) VALUES ($1, $2)
     ON CONFLICT (campaign_id) DO UPDATE SET scene_id = EXCLUDED.scene_id`,
    [campaignId, sceneId],
  );
}

/** Whether a scene shows this image, as its map or as a token. */
export async function isInScene(tx: Queryable, fileId: string): Promise<boolean> {
  const { rows } = await tx.query<{ used: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM scenes WHERE background_id = $1)
         OR EXISTS (SELECT 1 FROM scene_tokens WHERE image_id = $1) AS used`,
    [fileId],
  );
  return rows[0]?.used ?? false;
}

export type FogChange = {
  /** Whether what was drawn before is gone. */
  readonly clear: boolean;
  readonly stroke?: FogStroke;
};

/** Writes a scene, the tokens that differ from `before`, and what changed of its fog. */
export async function saveScene(
  tx: Queryable,
  before: SceneRecord | undefined,
  scene: SceneRecord,
  fog?: FogChange,
): Promise<void> {
  const { sceneId, campaignId, backgroundFileId, revision, imageRevision, dabs } = scene;
  await tx.query(
    `INSERT INTO scenes (id, campaign_id, background_id, revision, image_revision, dabs, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, now(), now())
     ON CONFLICT (id) DO UPDATE SET background_id = EXCLUDED.background_id, revision = EXCLUDED.revision,
       image_revision = EXCLUDED.image_revision, dabs = EXCLUDED.dabs, updated_at = EXCLUDED.updated_at`,
    [sceneId, campaignId, backgroundFileId, revision, imageRevision, dabs],
  );

  const stay = new Set(scene.tokens.map(({ tokenId }) => tokenId));
  const gone = (before?.tokens ?? []).filter(({ tokenId }) => !stay.has(tokenId));
  if (gone.length > 0) {
    await tx.query("DELETE FROM scene_tokens WHERE id = ANY($1)", [gone.map(({ tokenId }) => tokenId)]);
  }
  const same = new Set(before?.tokens);
  const changed = scene.tokens.filter((token) => !same.has(token));
  if (changed.length > 0) {
    await tx.query(
      `INSERT INTO scene_tokens (id, scene_id, placed, label, x, y, size, visible, revealed, image_id)
       SELECT t."tokenId", $1, t.placed, t.label, t.x, t.y, t.size, t.visible, t.revealed, t."imageFileId"
       FROM json_to_recordset($2) AS t("tokenId" uuid, placed integer, label text, x double precision,
         y double precision, size double precision, visible boolean, revealed boolean, "imageFileId" uuid)
       ON CONFLICT (id) DO UPDATE SET x = EXCLUDED.x, y = EXCLUDED.y, revealed = EXCLUDED.revealed`,
      [sceneId, JSON.stringify(changed)],
    );
  }

  if (fog?.clear) await tx.query("DELETE FROM scene_fog WHERE scene_id = $1", [sceneId]);
  if (fog?.stroke !== undefined) {
    const { mode, runs } = fog.stroke;
    const lists = [runs.map(({ x }) => x), runs.map(({ y }) => y), runs.map(({ r }) => r)];
    await tx.query(
      "INSERT INTO scene_fog (scene_id, revision, mode, xs, ys, rs) VALUES ($1, $2, $3, $4, $5, $6)",
      [sceneId, revision, mode, ...lists],
    );
  }
}
