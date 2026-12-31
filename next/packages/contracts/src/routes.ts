import { Type } from "@sinclair/typebox";

import { campaignCharacterRoutes } from "./campaign-characters.ts";
import { campaignContentRoutes } from "./campaign-content.ts";
import { campaignProposalRoutes, campaignTemplateRoutes } from "./campaign-templates.ts";
import { campaignImageRoutes } from "./campaign-images.ts";
import { campaignCompositionRoutes, campaignRecordRoutes } from "./campaign-records.ts";
import { campaignScreenRoutes } from "./campaign-screens.ts";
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
import { sampleRoutes } from "./samples.ts";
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

const groups = [
  contractRoutes,
  identityRoutes,
  systemRoutes,
  extensionRoutes,
  sampleRoutes,
  characterRoutes,
  characterEditRoutes,
  characterRollRoutes,
  characterImageRoutes,
  characterCompositionRoutes,
  campaignRoutes,
  campaignScreenRoutes,
  campaignCharacterRoutes,
  campaignContentRoutes,
  campaignTemplateRoutes,
  campaignProposalRoutes,
  campaignRecordRoutes,
  campaignCompositionRoutes,
  campaignImageRoutes,
  eventRoutes,
  sceneRoutes,
  displayRoutes,
  physicalRollRoutes,
] as const;

type RoutesOf<Group> = Group extends Readonly<Record<string, RouteContract>> ? Group[keyof Group] : never;
/** Each route with its own input and output, for a client that looks them up by method and path. */
export type ApiRoute = RoutesOf<(typeof groups)[number]>;

/** Every route under `/api/v1`. */
export const apiRoutes: readonly RouteContract[] = groups.flatMap((group): RouteContract[] =>
  Object.values(group),
);
