import { ImageDescriptorSchema } from "@sweetroll/rules/schema";
import type { Static } from "@sinclair/typebox";

import { characterParams } from "./characters.ts";
import {
  IdempotencyKey,
  IMAGE_BODY_LIMIT,
  ImageRevision,
  ImageState,
  imageUpload,
  nullable,
  object,
  Revision,
  Uuid,
} from "./common.ts";
import { route } from "./route.ts";

// A character's pictures: its portrait and the art of its entries.

export const PortraitState = object({ revision: ImageRevision, portrait: nullable(ImageDescriptorSchema) });
export type PortraitState = Static<typeof PortraitState>;

const portraitCommand = {
  expectedCharacterRevision: Revision,
  expectedPortraitRevision: ImageRevision,
  idempotencyKey: IdempotencyKey,
};
const entryImageCommand = {
  expectedCharacterRevision: Revision,
  expectedImageRevision: ImageRevision,
  idempotencyKey: IdempotencyKey,
};
const entryParams = object({ characterId: Uuid, entryId: Uuid });
const portraitFileParams = object({ characterId: Uuid, fileId: Uuid });
const entryFileParams = object({ characterId: Uuid, entryId: Uuid, fileId: Uuid });

const read = { access: "characters:read" } as const;
const write = { access: "characters:write" } as const;
const image = { status: 200, binary: true } as const;

export const characterImageRoutes = {
  readCharacterPortrait: route({
    id: "readCharacterPortrait",
    method: "GET",
    path: "/characters/{characterId}/portrait",
    description: "Read what the portrait is, and its revision.",
    ...read,
    params: characterParams,
    success: { status: 200, schema: PortraitState },
  }),
  setCharacterPortrait: route({
    id: "setCharacterPortrait",
    method: "PUT",
    path: "/characters/{characterId}/portrait",
    description: "Upload or replace the portrait.",
    ...write,
    params: characterParams,
    body: object({ ...portraitCommand, ...imageUpload }),
    success: { status: 200, schema: PortraitState },
    bodyLimit: IMAGE_BODY_LIMIT,
    bucket: "upload",
  }),
  removeCharacterPortrait: route({
    id: "removeCharacterPortrait",
    method: "DELETE",
    path: "/characters/{characterId}/portrait",
    description: "Remove the portrait.",
    ...write,
    params: characterParams,
    body: object(portraitCommand),
    success: { status: 200, schema: PortraitState },
  }),
  downloadCurrentPortraitThumbnail: route({
    id: "downloadCurrentPortraitThumbnail",
    method: "GET",
    path: "/characters/{characterId}/portrait/thumbnail",
    description: "Download a WebP thumbnail of the portrait as it is now.",
    ...read,
    params: characterParams,
    success: image,
  }),
  downloadPortrait: route({
    id: "downloadPortrait",
    method: "GET",
    path: "/characters/{characterId}/portrait/{fileId}",
    description: "Download the portrait with this file ID while it is the character's portrait.",
    ...read,
    params: portraitFileParams,
    success: image,
  }),
  downloadPortraitThumbnail: route({
    id: "downloadPortraitThumbnail",
    method: "GET",
    path: "/characters/{characterId}/portrait/{fileId}/thumbnail",
    description: "Download a WebP thumbnail of the portrait with this file ID while it is current.",
    ...read,
    params: portraitFileParams,
    success: image,
  }),
  readCharacterEntryImage: route({
    id: "readCharacterEntryImage",
    method: "GET",
    path: "/characters/{characterId}/entries/{entryId}/image",
    description: "Read what an entry's art is, its own or its template's, and its revision.",
    ...read,
    params: entryParams,
    success: { status: 200, schema: ImageState },
  }),
  setCharacterEntryImage: route({
    id: "setCharacterEntryImage",
    method: "PUT",
    path: "/characters/{characterId}/entries/{entryId}/image",
    description: "Upload art for an entry. It takes the place of the template's.",
    ...write,
    params: entryParams,
    body: object({ ...entryImageCommand, ...imageUpload }),
    success: { status: 200, schema: ImageState },
    bodyLimit: IMAGE_BODY_LIMIT,
    bucket: "upload",
  }),
  removeCharacterEntryImage: route({
    id: "removeCharacterEntryImage",
    method: "DELETE",
    path: "/characters/{characterId}/entries/{entryId}/image",
    description: "Remove an entry's art. The template's does not come back.",
    ...write,
    params: entryParams,
    body: object(entryImageCommand),
    success: { status: 200, schema: ImageState },
  }),
  downloadCurrentEntryImageThumbnail: route({
    id: "downloadCurrentEntryImageThumbnail",
    method: "GET",
    path: "/characters/{characterId}/entries/{entryId}/image/thumbnail",
    description: "Download a WebP thumbnail of an entry's art as it is now.",
    ...read,
    params: entryParams,
    success: image,
  }),
  downloadEntryImage: route({
    id: "downloadEntryImage",
    method: "GET",
    path: "/characters/{characterId}/entries/{entryId}/image/{fileId}",
    description: "Download the entry art with this file ID while the entry shows it.",
    ...read,
    params: entryFileParams,
    success: image,
  }),
  downloadEntryImageThumbnail: route({
    id: "downloadEntryImageThumbnail",
    method: "GET",
    path: "/characters/{characterId}/entries/{entryId}/image/{fileId}/thumbnail",
    description: "Download a WebP thumbnail of the entry art with this file ID while the entry shows it.",
    ...read,
    params: entryFileParams,
    success: image,
  }),
} as const;
