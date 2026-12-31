import { ImageDescriptorSchema } from "@sweetroll/rules/schema";
import { type Static, Type } from "@sinclair/typebox";

import { campaignParams } from "./campaigns.ts";
import { IMAGE_BODY_LIMIT, imageUpload, nullable, object, Revision, Text, Uuid } from "./common.ts";
import { route } from "./route.ts";

// The pictures of a campaign that its scenes show. Only GMs see the originals.

const Count = Type.Integer({ minimum: 0 });

export const Media = object({
  fileId: Uuid,
  campaignId: Uuid,
  name: Text,
  mediaType: ImageDescriptorSchema.properties.contentType,
  sizeBytes: Count,
  width: Count,
  height: Count,
  checksum: Text,
  revision: Revision,
});
export type Media = Static<typeof Media>;
export const MediaPage = object({ images: Type.Array(Media), nextCursor: nullable(Uuid) });
export type MediaPage = Static<typeof MediaPage>;

const fileParams = object({ campaignId: Uuid, fileId: Uuid });
const read = { access: "campaigns:read" } as const;
const write = { access: "campaigns:write" } as const;
const image = { status: 200, binary: true } as const;

export const campaignImageRoutes = {
  listCampaignImages: route({
    id: "listCampaignImages",
    method: "GET",
    path: "/campaigns/{campaignId}/images",
    description: "List the campaign's pictures. For GMs.",
    ...read,
    params: campaignParams,
    query: object({
      limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })),
      cursor: Type.Optional(Uuid),
    }),
    success: { status: 200, schema: MediaPage },
  }),
  uploadCampaignImage: route({
    id: "uploadCampaignImage",
    method: "POST",
    path: "/campaigns/{campaignId}/images",
    description: "Upload a picture for the campaign's scenes. For GMs.",
    ...write,
    params: campaignParams,
    body: object({
      name: Type.String({ minLength: 1, maxLength: 256 }),
      contentType: imageUpload.contentType,
      dataBase64: imageUpload.dataBase64,
      idempotencyKey: Uuid,
    }),
    success: { status: 201, schema: Media },
    bodyLimit: IMAGE_BODY_LIMIT,
    bucket: "upload",
  }),
  deleteCampaignImage: route({
    id: "deleteCampaignImage",
    method: "DELETE",
    path: "/campaigns/{campaignId}/images/{fileId}",
    description: "Delete a picture that no scene uses. For GMs.",
    ...write,
    params: fileParams,
    body: object({ expectedRevision: Revision, idempotencyKey: Uuid }),
    success: { status: 200, schema: Media },
  }),
  downloadCampaignImage: route({
    id: "downloadCampaignImage",
    method: "GET",
    path: "/campaigns/{campaignId}/images/{fileId}/original",
    description: "Download a picture. For GMs.",
    ...read,
    params: fileParams,
    success: image,
  }),
  downloadCampaignImageThumbnail: route({
    id: "downloadCampaignImageThumbnail",
    method: "GET",
    path: "/campaigns/{campaignId}/images/{fileId}/thumbnail",
    description: "Download a WebP thumbnail of a picture. For GMs.",
    ...read,
    params: fileParams,
    success: image,
  }),
} as const;
