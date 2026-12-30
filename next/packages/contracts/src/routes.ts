import { Type } from "@sinclair/typebox";

import { campaignCharacterRoutes } from "./campaign-characters.ts";
import { campaignContentRoutes } from "./campaign-content.ts";
import { campaignProposalRoutes, campaignTemplateRoutes } from "./campaign-templates.ts";
import { campaignImageRoutes } from "./campaign-images.ts";
import { campaignCompositionRoutes, campaignRecordRoutes } from "./campaign-records.ts";
import { campaignRoutes } from "./campaigns.ts";
import { characterEditRoutes } from "./character-edits.ts";
import { characterImageRoutes } from "./character-images.ts";
import { characterRollRoutes } from "./character-rolls.ts";
import { characterRoutes } from "./characters.ts";
import { characterCompositionRoutes } from "./compositions.ts";
import { displayRoutes } from "./displays.ts";
import { eventRoutes } from "./events.ts";
import { extensionRoutes } from "./extensions.ts";
import { identityRoutes } from "./identity.ts";
import { physicalRollRoutes } from "./physical-rolls.ts";
import { type RouteContract, route } from "./route.ts";
import { sceneRoutes } from "./scenes.ts";
import { systemRoutes } from "./systems.ts";

/** Commands other than uploads and documents are small. */
export const DEFAULT_BODY_LIMIT = 128 * 1024;

export const contractRoutes = {
  readContract: route({
    id: "getOpenApiDocument",
    method: "GET",
    path: "/openapi.json",
    description: "This document.",
    access: "anyone",
    success: { status: 200, schema: Type.Object({}, { additionalProperties: true }) },
  }),
} as const;

/** Every route under `/api/v1`. */
export const apiRoutes: readonly RouteContract[] = [
  ...Object.values(contractRoutes),
  ...Object.values(identityRoutes),
  ...Object.values(systemRoutes),
  ...Object.values(extensionRoutes),
  ...Object.values(characterRoutes),
  ...Object.values(characterEditRoutes),
  ...Object.values(characterRollRoutes),
  ...Object.values(characterImageRoutes),
  ...Object.values(characterCompositionRoutes),
  ...Object.values(campaignRoutes),
  ...Object.values(campaignCharacterRoutes),
  ...Object.values(campaignContentRoutes),
  ...Object.values(campaignTemplateRoutes),
  ...Object.values(campaignProposalRoutes),
  ...Object.values(campaignRecordRoutes),
  ...Object.values(campaignCompositionRoutes),
  ...Object.values(campaignImageRoutes),
  ...Object.values(eventRoutes),
  ...Object.values(sceneRoutes),
  ...Object.values(displayRoutes),
  ...Object.values(physicalRollRoutes),
];
