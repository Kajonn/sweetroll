import type { ImageState } from "@sweetroll/contracts";
import { findAsset } from "../../kernel/assets.ts";
import { type CommandMeta, type CommandResult, type Feature, staleRevision } from "../../kernel/command.ts";
import { changeImage, type ImageChange, type ImageUpload } from "../../kernel/image-commands.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { AssetVariant } from "../../platform/asset-files.ts";
import { characterRights } from "../../policy/characters.ts";
import { notFound } from "../systems/services.ts";
import { characterChanged } from "./events.ts";
import { refuseArchived } from "./play.ts";
import {
  type CharacterArt,
  type CharacterRecord,
  type FoundCharacter,
  findCharacter,
  saveCharacter,
} from "./records.ts";
import type { CharacterServices } from "./services.ts";
import { entryImage, openCharacter } from "./sheet.ts";

// A character's portrait and the art of its entries. Each picture has its own
// revision; changing one does not change the revision of the sheet.

export type PictureOf = {
  readonly characterId: string;
  /** Null for the portrait. */
  readonly entryId: string | null;
};

const pictureOf = (character: CharacterRecord, entryId: string | null): ImageState | undefined =>
  entryId === null ? character.art.portrait : entryImage(character, entryId);

const withPicture = (art: CharacterArt, entryId: string | null, state: ImageState): CharacterArt =>
  entryId === null ? { ...art, portrait: state } : { ...art, entries: { ...art.entries, [entryId]: state } };

export async function readPicture(
  services: CharacterServices,
  principal: Principal,
  { characterId, entryId }: PictureOf,
): Promise<ImageState | undefined> {
  const character = await openCharacter(services.pool, principal, characterId);
  return character && pictureOf(character, entryId);
}

type SetPicture = PictureOf & { readonly expectedImageRevision: number } & ImageChange;
type OpenPicture = { readonly character: FoundCharacter; readonly picture: ImageState };

const setPicture = (dropped: string[]): Feature<SetPicture, OpenPicture, CharacterRecord, ImageState> => ({
  kind: "character.picture",
  scope: "characters:write",
  receiptInput: ({ image: _image, ...request }) => request,
  async load(tx, { characterId, entryId }, principal) {
    const character = await findCharacter(tx, principal.userId, characterId, { lock: true });
    const picture = character && pictureOf(character, entryId);
    return character && picture && { character, picture };
  },
  canAccess: (principal, { character }) => characterRights(principal, character).change,
  revision: ({ character }) => character.revision,
  decide({ character, picture }, { entryId, expectedImageRevision, image }) {
    const archived = refuseArchived(character);
    if (archived !== undefined) return archived;
    if (picture.revision !== expectedImageRevision) return staleRevision(picture.revision);
    const next: ImageState = { revision: picture.revision + 1, image };
    const { characterId } = character;
    return {
      ok: true,
      change: { ...character, art: withPicture(character.art, entryId, next) },
      result: next,
      audit: [
        {
          scopeType: "character",
          scopeId: characterId,
          kind: entryId === null ? "portrait_changed" : "entry_image_changed",
          details: { ...(entryId !== null && { entryId }), assetId: image?.fileId ?? null },
        },
      ],
      announce: characterChanged({ ...character, revision: undefined }),
    };
  },
  async save(tx, { character }, next) {
    dropped.push(...(await saveCharacter(tx, character, next)));
  },
});

/** Sets a picture, or removes it when `upload` is null. An entry then shows none, not its template's. */
export async function changePicture(
  services: CharacterServices,
  principal: Principal,
  target: PictureOf & { readonly expectedImageRevision: number },
  upload: ImageUpload | null,
  meta: CommandMeta,
): Promise<CommandResult<ImageState>> {
  const character = await openCharacter(services.pool, principal, target.characterId, "change");
  const picture = character && pictureOf(character, target.entryId);
  if (character === undefined || picture === undefined) return notFound;
  return changeImage(services, principal, target, upload, meta, {
    feature: setPicture,
    revision: picture.revision,
    refuse() {
      const archived = refuseArchived(character);
      if (archived !== undefined) return archived;
      if (character.revision !== meta.expectedRevision) return staleRevision(character.revision);
      return picture.revision === target.expectedImageRevision ? undefined : staleRevision(picture.revision);
    },
  });
}

/** The bytes of a picture, while the character still shows it. Without `fileId`, of the one it shows now. */
export async function downloadPicture(
  services: CharacterServices,
  principal: Principal,
  target: PictureOf,
  fileId: string | undefined,
  variant: AssetVariant,
): Promise<{ contentType: string; bytes: Buffer } | undefined> {
  const image = (await readPicture(services, principal, target))?.image;
  if (image == null || (fileId !== undefined && image.fileId !== fileId.toLowerCase())) return undefined;
  const asset = await findAsset(services.pool, image.fileId);
  const bytes = asset && (await services.assets.read(asset, variant));
  return asset && bytes && { contentType: variant === "thumbnail" ? "image/webp" : asset.mediaType, bytes };
}
