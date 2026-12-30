import type { ShownScene } from "@sweetroll/contracts";
import { hashSecret, isSessionSecret } from "../../identity/secrets.ts";
import type { Queryable } from "../../platform/database.ts";

// What a display may see of a scene: its map, and the visible tokens that
// stand in the open. The query that checks the display's secret also leaves
// everything else out, so nothing hidden is ever in a hand that sends it on.

export type AskedByDisplay = {
  readonly displayId: string;
  readonly sceneId: string;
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
  id: string;
  campaign_id: string;
  revision: number;
  image_revision: number;
  tokens: Shown["tokens"];
};

/** `undefined` when the display has no access, whatever the reason. */
export async function findShown(
  tx: Queryable,
  { displayId, sceneId, secret }: AskedByDisplay,
): Promise<Shown | undefined> {
  if (secret === undefined || !isSessionSecret(secret)) return undefined;
  const { rows } = await tx.query<ShownRow>(
    `SELECT d.id AS display_id, s.id, s.campaign_id, s.revision, s.image_revision,
       (SELECT coalesce(json_agg(json_build_object('tokenId', t.id, 'label', t.label, 'x', t.x, 'y', t.y,
                                                   'size', t.size, 'imageFileId', t.image_id)
                                 ORDER BY t.placed), '[]')
        FROM scene_tokens t WHERE t.scene_id = s.id AND t.visible AND t.revealed) AS tokens
     FROM displays d JOIN scenes s ON s.campaign_id = d.campaign_id
     WHERE d.id = $1 AND d.secret_hash = $2 AND d.revoked_at IS NULL AND s.id = $3`,
    [displayId, hashSecret(secret), sceneId],
  );
  const row = rows[0];
  return (
    row && {
      displayId: row.display_id,
      campaignId: row.campaign_id,
      sceneId: row.id,
      revision: row.revision,
      imageRevision: row.image_revision,
      tokens: row.tokens,
    }
  );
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
