import { characterImageRoutes, type ImageState, type PortraitState } from "@sweetroll/contracts";
import {
  changePicture,
  downloadPicture,
  type PictureOf,
  readPicture,
} from "../features/characters/images.ts";
import type { CharacterServices } from "../features/characters/services.ts";
import type { AssetVariant } from "../platform/asset-files.ts";
import { commandResult, found } from "./commands.ts";
import type { Mount } from "./router.ts";

const portraitJson = ({ revision, image }: ImageState): PortraitState => ({ revision, portrait: image });

type Revisions = { expectedCharacterRevision: number; idempotencyKey: string };
const metaOf = ({ expectedCharacterRevision, idempotencyKey }: Revisions, requestId: string) => ({
  expectedRevision: expectedCharacterRevision,
  idempotencyKey,
  requestId,
});

export function registerCharacterImageRoutes(mount: Mount, services: CharacterServices): void {
  const portraitOf = ({ characterId }: { characterId: string }): PictureOf => ({
    characterId,
    entryId: null,
  });

  mount(characterImageRoutes.readCharacterPortrait, async ({ principal, params }) =>
    portraitJson(found(await readPicture(services, principal, portraitOf(params)))),
  );

  mount(characterImageRoutes.setCharacterPortrait, async ({ principal, params, body, request, reply }) => {
    const { expectedPortraitRevision: expectedImageRevision, description, contentType, dataBase64 } = body;
    const target = { ...portraitOf(params), expectedImageRevision };
    const upload = { description, contentType, dataBase64 };
    const meta = metaOf(body, request.id);
    return portraitJson(commandResult(reply, await changePicture(services, principal, target, upload, meta)));
  });

  mount(characterImageRoutes.removeCharacterPortrait, async ({ principal, params, body, request, reply }) => {
    const target = { ...portraitOf(params), expectedImageRevision: body.expectedPortraitRevision };
    const meta = metaOf(body, request.id);
    return portraitJson(commandResult(reply, await changePicture(services, principal, target, null, meta)));
  });

  mount(characterImageRoutes.readCharacterEntryImage, async ({ principal, params }) =>
    found(await readPicture(services, principal, params)),
  );

  mount(characterImageRoutes.setCharacterEntryImage, async ({ principal, params, body, request, reply }) => {
    const { expectedImageRevision, description, contentType, dataBase64 } = body;
    const target = { ...params, expectedImageRevision };
    const upload = { description, contentType, dataBase64 };
    const meta = metaOf(body, request.id);
    return commandResult(reply, await changePicture(services, principal, target, upload, meta));
  });

  mount(
    characterImageRoutes.removeCharacterEntryImage,
    async ({ principal, params, body, request, reply }) => {
      const target = { ...params, expectedImageRevision: body.expectedImageRevision };
      const meta = metaOf(body, request.id);
      return commandResult(reply, await changePicture(services, principal, target, null, meta));
    },
  );

  registerDownloads(mount, services);
}

function registerDownloads(mount: Mount, services: CharacterServices): void {
  type Params = { characterId: string; entryId?: string; fileId?: string };
  const download =
    (variant: AssetVariant) =>
    async ({ principal, params }: { principal: Parameters<typeof downloadPicture>[1]; params: Params }) => {
      const target = { characterId: params.characterId, entryId: params.entryId ?? null };
      return found(await downloadPicture(services, principal, target, params.fileId, variant));
    };

  mount(characterImageRoutes.downloadCurrentPortraitThumbnail, download("thumbnail"));
  mount(characterImageRoutes.downloadPortrait, download("image"));
  mount(characterImageRoutes.downloadPortraitThumbnail, download("thumbnail"));
  mount(characterImageRoutes.downloadCurrentEntryImageThumbnail, download("thumbnail"));
  mount(characterImageRoutes.downloadEntryImage, download("image"));
  mount(characterImageRoutes.downloadEntryImageThumbnail, download("thumbnail"));
}
