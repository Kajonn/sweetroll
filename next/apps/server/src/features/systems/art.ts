import type { Static } from "@sinclair/typebox";
import type { Diagnostic } from "@sweetroll/contracts";
import type { ImageDescriptor } from "@sweetroll/rules/schema";
import {
  type Asset,
  type AssetHolder,
  holderAssets,
  lockOwnedAssets,
  replaceHolderRefs,
} from "../../kernel/assets.ts";
import type { Queryable } from "../../platform/database.ts";

// The art of item templates. A document names its art by descriptor; the
// asset references of the draft and of each version, one slot per template,
// decide what is kept and what may be downloaded.

export type Finding = Static<typeof Diagnostic>;

type Illustrated = {
  readonly templates: readonly { readonly id: string; readonly image?: ImageDescriptor | undefined }[];
};

export const draftArt = (systemId: string): AssetHolder => ({
  holderType: "system_draft",
  holderId: systemId,
});
export const versionArt = (versionId: string): AssetHolder => ({
  holderType: "system_version",
  holderId: versionId,
});

const artSlots = (document: Illustrated): Map<string, string> =>
  new Map(document.templates.flatMap(({ id, image }) => (image === undefined ? [] : [[id, image.fileId]])));

export const describeAsset = (asset: Asset, description: string): ImageDescriptor => ({
  fileId: asset.id,
  description,
  contentType: asset.mediaType,
  width: asset.width,
  height: asset.height,
  sizeBytes: asset.sizeBytes,
  checksum: asset.sha256,
});

function describes(image: ImageDescriptor, asset: Asset | undefined): boolean {
  if (asset === undefined || image.description.trim() === "") return false;
  const expected = describeAsset(asset, image.description);
  return (Object.keys(expected) as (keyof ImageDescriptor)[]).every((key) => image[key] === expected[key]);
}

/**
 * Finds art that the document's owner did not upload, or describes wrongly.
 * The assets that pass stay locked, so they cannot be released before the
 * document refers to them.
 */
export async function checkArt(tx: Queryable, ownerId: string, document: Illustrated): Promise<Finding[]> {
  const assets = await lockOwnedAssets(tx, ownerId, [...new Set(artSlots(document).values())]);
  return document.templates.flatMap(({ image }, index) =>
    image === undefined || describes(image, assets.get(image.fileId))
      ? []
      : [
          {
            code: "unavailable_image",
            path: `/templates/${index}/image`,
            message: "This image is not one of yours, or its description does not match the stored file.",
            severity: "error" as const,
          },
        ],
  );
}

/** Points a draft or version at exactly the art its document names; returns the assets it let go. */
export const attachArt = (tx: Queryable, holder: AssetHolder, document: Illustrated): Promise<string[]> =>
  replaceHolderRefs(tx, holder, artSlots(document));

/** Lets go of the art of a system that is being deleted: its draft's and every version's. */
export async function detachSystemArt(tx: Queryable, systemId: string): Promise<string[]> {
  const { rows } = await tx.query<{ asset_id: string }>(
    `DELETE FROM asset_refs WHERE (holder_type = 'system_draft' AND holder_id = $1)
       OR (holder_type = 'system_version' AND holder_id IN
           (SELECT id FROM system_versions WHERE system_id = $1))
     RETURNING asset_id`,
    [systemId],
  );
  return rows.map((row) => row.asset_id);
}

/** The stored image of one template, if `fileId` is still its art. */
export async function findArt(
  tx: Queryable,
  holder: AssetHolder,
  templateId: string,
  fileId: string,
): Promise<Asset | undefined> {
  const asset = (await holderAssets(tx, holder)).get(templateId);
  return asset?.id === fileId ? asset : undefined;
}
