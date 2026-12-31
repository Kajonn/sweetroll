import { contractRoutes } from "@sweetroll/contracts";
import { openApiDocument } from "@sweetroll/contracts/openapi";
import { type ErrorReporter, ignoreErrors } from "@sweetroll/rules";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import type { CharacterServices } from "../features/characters/services.ts";
import type { SystemServices } from "../features/systems/services.ts";
import type { Identity } from "../identity/identity.ts";
import type { ChangeHub } from "../kernel/change-hub.ts";
import type { Kernel } from "../kernel/command.ts";
import type { AuthSettings } from "../platform/config.ts";
import { isStorable } from "../platform/storable-text.ts";
import { registerCampaignNoteRoutes } from "./campaign-note-routes.ts";
import { registerCampaignRoutes } from "./campaign-routes.ts";
import { registerCampaignRulesRoutes } from "./campaign-rules-routes.ts";
import { registerCampaignTemplateRoutes } from "./campaign-template-routes.ts";
import { registerCharacterImageRoutes } from "./character-image-routes.ts";
import { registerCharacterPlayRoutes } from "./character-play-routes.ts";
import { registerCharacterRoutes } from "./character-routes.ts";
import { registerDisplayRoutes } from "./display-routes.ts";
import { HttpError } from "./errors.ts";
import { registerEventRoutes } from "./event-routes.ts";
import { registerExtensionRoutes } from "./extension-routes.ts";
import { registerDevelopmentRoutes, registerIdentityRoutes } from "./identity-routes.ts";
import { registerPhysicalRollRoutes } from "./physical-roll-routes.ts";
import { registerPrincipal } from "./principal.ts";
import { DEFAULT_RATE_LIMITS, type RateLimits, registerRateLimits } from "./rate-limits.ts";
import { createRouter, requireContracts } from "./router.ts";
import { registerSampleRoutes } from "./sample-routes.ts";
import { registerSceneRoutes } from "./scene-routes.ts";
import { createStreams, type StreamOptions } from "./streams.ts";
import { registerSystemRoutes } from "./system-routes.ts";
import { validatorCompiler } from "./validation.ts";

export type ApiDependencies = {
  identity: Identity;
  auth: AuthSettings;
  kernel: Kernel;
  pool: Pool;
  systems: SystemServices;
  characters: CharacterServices;
  /** Without it nobody can follow changes. */
  hub?: ChangeHub;
  streams?: Partial<Pick<StreamOptions, "total" | "beatMs" | "patienceMs" | "sweepMs">>;
  reportError?: ErrorReporter;
  rateLimits?: RateLimits;
  /** Checks every answer against its contract. On in tests and development. */
  checkResponses?: boolean;
};

const silentHub: ChangeHub = { listen: () => undefined, close: async () => {} };

/** Everything under /api: one validator, one principal, private responses. */
export function registerApi(deps: ApiDependencies) {
  return async (api: FastifyInstance): Promise<void> => {
    api.setValidatorCompiler(validatorCompiler);
    requireContracts(api);
    api.addHook("onSend", async (_request, reply) => {
      if (!reply.hasHeader("cache-control")) reply.header("cache-control", "no-store");
    });
    api.addHook("preValidation", async (request) => {
      if (!isStorable(request.body)) {
        throw new HttpError("bad_request", "The text contains characters that cannot be stored.");
      }
    });
    registerPrincipal(api, deps);
    const rateLimits = deps.rateLimits ?? DEFAULT_RATE_LIMITS;
    const { anonymous } = registerRateLimits(api, { pool: deps.pool, limits: rateLimits });

    const checkResponses = deps.checkResponses ?? false;
    if (deps.auth.mode !== "locked") {
      registerDevelopmentRoutes(createRouter(api, { prefix: "/dev", checkResponses }), deps);
    }
    const mount = createRouter(api, { prefix: "/v1", checkResponses });
    const document = openApiDocument();
    mount(contractRoutes.readContract, async () => document);
    registerIdentityRoutes(mount, { ...deps, simulatedDice: deps.characters.simulatedDice });
    registerSystemRoutes(mount, deps.systems);
    registerExtensionRoutes(mount, deps.systems);
    registerSampleRoutes(mount, deps.systems);
    registerCharacterRoutes(mount, deps.characters);
    registerCharacterPlayRoutes(mount, deps.characters);
    registerCharacterImageRoutes(mount, deps.characters);
    registerCampaignRoutes(mount, deps.characters);
    registerCampaignNoteRoutes(mount, deps.characters);
    registerCampaignTemplateRoutes(mount, deps.characters);
    registerCampaignRulesRoutes(mount, deps.characters);
    registerSceneRoutes(mount, deps.characters);
    registerPhysicalRollRoutes(mount, deps.characters);

    const reportError = deps.reportError ?? ignoreErrors;
    const { liveCredentials } = deps.identity;
    const streams = createStreams({
      hub: deps.hub ?? silentHub,
      liveCredentials,
      reportError,
      ...deps.streams,
    });
    api.addHook("preClose", async () => streams.close());
    registerEventRoutes(mount, { pool: deps.pool, streams, reportError });
    registerDisplayRoutes(mount, {
      pool: deps.pool,
      kernel: deps.kernel,
      assets: deps.systems.assets,
      streams,
      reportError,
      rateLimits,
      anonymous,
    });
  };
}
