import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import type { Identity } from "../identity/identity.ts";
import type { Kernel } from "../kernel/command.ts";
import type { AuthSettings } from "../platform/config.ts";
import { registerIdentityRoutes } from "./identity-routes.ts";
import { registerPrincipal } from "./principal.ts";
import { type RateLimits, registerRateLimits } from "./rate-limits.ts";
import { validatorCompiler } from "./validation.ts";

export type ApiDependencies = {
  identity: Identity;
  auth: AuthSettings;
  kernel: Kernel;
  pool: Pool;
  rateLimits?: RateLimits;
};

/** Everything under /api: one validator, one principal, private responses. */
export function registerApi(deps: ApiDependencies) {
  return async (api: FastifyInstance): Promise<void> => {
    api.setValidatorCompiler(validatorCompiler);
    api.addHook("onSend", async (_request, reply) => {
      if (!reply.hasHeader("cache-control")) reply.header("cache-control", "no-store");
    });
    registerPrincipal(api, deps);
    registerRateLimits(api, { pool: deps.pool, ...(deps.rateLimits && { limits: deps.rateLimits }) });
    registerIdentityRoutes(api, deps);
  };
}
