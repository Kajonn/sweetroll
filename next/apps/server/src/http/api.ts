import { contractRoutes } from "@sweetroll/contracts";
import { openApiDocument } from "@sweetroll/contracts/openapi";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import type { Identity } from "../identity/identity.ts";
import type { Kernel } from "../kernel/command.ts";
import type { AuthSettings } from "../platform/config.ts";
import { registerDevelopmentRoutes, registerIdentityRoutes } from "./identity-routes.ts";
import { registerPrincipal } from "./principal.ts";
import { type RateLimits, registerRateLimits } from "./rate-limits.ts";
import { createRouter, requireContracts } from "./router.ts";
import { validatorCompiler } from "./validation.ts";

export type ApiDependencies = {
  identity: Identity;
  auth: AuthSettings;
  kernel: Kernel;
  pool: Pool;
  rateLimits?: RateLimits;
  /** Checks every answer against its contract. On in tests and development. */
  checkResponses?: boolean;
};

/** Everything under /api: one validator, one principal, private responses. */
export function registerApi(deps: ApiDependencies) {
  return async (api: FastifyInstance): Promise<void> => {
    api.setValidatorCompiler(validatorCompiler);
    requireContracts(api);
    api.addHook("onSend", async (_request, reply) => {
      if (!reply.hasHeader("cache-control")) reply.header("cache-control", "no-store");
    });
    registerPrincipal(api, deps);
    registerRateLimits(api, { pool: deps.pool, ...(deps.rateLimits && { limits: deps.rateLimits }) });

    const checkResponses = deps.checkResponses ?? false;
    if (deps.auth.mode !== "locked") {
      registerDevelopmentRoutes(createRouter(api, { prefix: "/dev", checkResponses }), deps);
    }
    const mount = createRouter(api, { prefix: "/v1", checkResponses });
    const document = openApiDocument();
    mount(contractRoutes.readContract, async () => document);
    registerIdentityRoutes(mount, deps);
  };
}
