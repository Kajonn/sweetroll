import type { ShownScene } from "@sweetroll/contracts";
import { hashSecret, isSessionSecret } from "../../identity/secrets.ts";
import type { Queryable } from "../../platform/database.ts";

// What a display may see of a scene: its map, and the visible tokens that
// stand in the open. The query that checks the display's secret also leaves
// everything else out, so nothing hidden is ever in a hand that sends it on.

export type AskedByDisplay = {
  readonly displayId: string;
  readonly secret: string | undefined;
};

export type Shown = {
  readonly displayId: string;
  readonly campaignId: string;
  readonly sceneId: string;
  readonly revision: number;
  readonly imageRevision: number;
  readonly tokens: readonly {
    readonly tokenId: string;
    readonly label: string;
    readonly x: number;
    readonly y: number;
    readonly size: number;
    readonly imageFileId: string | null;
  }[];
};

type ShownRow = {
  display_id: string;
  campaign_id: string;
  /** Null when the campaign shows no scene. */
  id: string | null;
  revision: number;
  image_revision: number;
  tokens: Shown["tokens"];
};

const toShown = (row: ShownRow & { id: string }): Shown => ({
  displayId: row.display_id,
  campaignId: row.campaign_id,
  sceneId: row.id,
  revision: row.revision,
  imageRevision: row.image_revision,
  tokens: row.tokens,
});

/** The display with the scene that `scene` says, a join with `s` that may use the third parameter. */
async function readShown(
  tx: Queryable,
  { displayId, secret }: AskedByDisplay,
  scene: string,
  ...more: readonly string[]
): Promise<ShownRow | undefined> {
  if (secret === undefined || !isSessionSecret(secret)) return undefined;
  const { rows } = await tx.query<ShownRow>(
    `SELECT d.id AS display_id, d.campaign_id, s.id, s.revision, s.image_revision,
       (SELECT coalesce(json_agg(json_build_object('tokenId', t.id, 'label', t.label, 'x', t.x, 'y', t.y,
                                                   'size', t.size, 'imageFileId', t.image_id)
                                 ORDER BY t.placed), '[]')
        FROM scene_tokens t WHERE t.scene_id = s.id AND t.visible AND t.revealed) AS tokens
     FROM displays d ${scene}
     WHERE d.id = $1 AND d.secret_hash = $2 AND d.revoked_at IS NULL`,
    [displayId, hashSecret(secret), ...more],
  );
  return rows[0];
}

/** One scene of the campaign. `undefined` when the display has no access to it, whatever the reason. */
export async function findShown(
  tx: Queryable,
  { sceneId, ...asked }: AskedByDisplay & { readonly sceneId: string },
): Promise<Shown | undefined> {
  const join = "JOIN scenes s ON s.campaign_id = d.campaign_id AND s.id = $3";
  const row = await readShown(tx, asked, join, sceneId);
  return row?.id ? toShown({ ...row, id: row.id }) : undefined;
}

export type OnDisplay = {
  readonly displayId: string;
  readonly campaignId: string;
  /** Null when the campaign shows no scene. */
  readonly shown: Shown | null;
};

/** What the display shows now. `undefined` when it has no access. */
export async function findOnDisplay(tx: Queryable, asked: AskedByDisplay): Promise<OnDisplay | undefined> {
  const join = `LEFT JOIN shown_scenes n ON n.campaign_id = d.campaign_id
     LEFT JOIN scenes s ON s.id = n.scene_id`;
  const row = await readShown(tx, asked, join);
  if (row === undefined) return undefined;
  const { id, display_id: displayId, campaign_id: campaignId } = row;
  return { displayId, campaignId, shown: id === null ? null : toShown({ ...row, id }) };
}

export function shownJson({ displayId, sceneId, revision, imageRevision, tokens }: Shown): ShownScene {
  const path = `/displays/${displayId}/scenes/${sceneId}`;
  return {
    sceneId,
    sceneRevision: revision,
    imageRevision,
    imageUrl: `${path}/image?rev=${imageRevision}`,
    tokens: tokens.map(({ imageFileId, ...token }) => ({
      ...token,
      // The same while the token moves, so that its picture is not loaded again.
      imageUrl: imageFileId && `${path}/tokens/${token.tokenId}/image?file=${imageFileId}`,
    })),
  };
}
