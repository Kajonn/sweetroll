import {
  DEFAULT_BODY_LIMIT,
  type RouteAccess,
  type RouteContract,
  type RouteInput,
  type RouteOutput,
  type Scope,
} from "@sweetroll/contracts";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { allows, type Principal } from "../kernel/principal.ts";
import { HttpError } from "./errors.ts";
import { EventBody } from "./event-body.ts";
import { requirePrincipal, requireSession } from "./principal.ts";
import { responseChecker } from "./validation.ts";

// The only way a route is added to the API: from its contract. The contract
// says who may call it and what it takes; the handler gets checked input.

declare module "fastify" {
  interface FastifyContextConfig {
    contract?: RouteContract;
  }
}

/** Image bytes; the browser may show them but nothing may store them. */
export type Binary = { contentType: string; bytes: Buffer };

type PrincipalOf<Access extends RouteAccess> = Access extends "anyone" | "display"
  ? Principal | undefined
  : Principal;

export type RouteCall<Contract extends RouteContract> = RouteInput<Contract> & {
  principal: PrincipalOf<Contract["access"]>;
  request: FastifyRequest;
  reply: FastifyReply;
};

type Result<Contract extends RouteContract> = Contract["success"] extends { binary: true }
  ? Binary
  : Contract["success"] extends { events: object }
    ? EventBody
    : RouteOutput<Contract>;

export type Mount = <Contract extends RouteContract>(
  contract: Contract,
  handler: (call: RouteCall<Contract>) => Promise<Result<Contract>>,
) => void;

const SAFE = "default-src 'none'; sandbox";

function checkAccess(access: RouteAccess, request: FastifyRequest): void {
  // The routes for displays check the display's own credential.
  if (access === "anyone" || access === "display") return;
  if (access === "session") {
    requireSession(request);
    return;
  }
  const principal = requirePrincipal(request);
  if (access === "signed_in") return;
  const missing = [access].flat().find((scope) => !allows(principal, scope));
  if (missing !== undefined) throw insufficientScope(missing);
}

export const insufficientScope = (scope: Scope) =>
  new HttpError("insufficient_scope", `This token lacks the ${scope} scope.`, { scope });

/**
 * Returns the function that adds routes under `prefix`. With `checkResponses`
 * every answer is checked against its contract, which tests and development
 * use; a mismatch is a bug and answers `internal`.
 */
export function createRouter(
  api: FastifyInstance,
  options: { prefix: string; checkResponses: boolean },
): Mount {
  return (contract: RouteContract, handler) => {
    const { success } = contract;
    // The schemas below have checked what the handler's types promise.
    const run = handler as (call: unknown) => Promise<unknown>;
    const check =
      options.checkResponses && success.schema !== undefined ? responseChecker(success.schema) : undefined;
    api.route({
      method: contract.method,
      url: options.prefix + contract.path.replace(/\{(\w+)\}/g, ":$1"),
      // A request for the head of a stream would open one.
      exposeHeadRoute: success.events === undefined,
      bodyLimit: contract.bodyLimit ?? DEFAULT_BODY_LIMIT,
      config: { contract, ...(contract.bucket === undefined ? {} : { rateBucket: contract.bucket }) },
      schema: {
        ...(contract.params && { params: contract.params }),
        ...(contract.query && { querystring: contract.query }),
        ...(contract.body && { body: contract.body }),
      },
      onRequest: async (request) => checkAccess(contract.access, request),
      async handler(request, reply) {
        const result = await run({
          principal: request.principal,
          params: request.params,
          query: request.query,
          body: request.body,
          request,
          reply,
        });
        if (success.binary === true) {
          const { contentType, bytes } = result as Binary;
          return reply
            .header("cache-control", "private, no-store")
            .header("content-security-policy", SAFE)
            .type(contentType)
            .send(bytes);
        }
        if (result instanceof EventBody) {
          return reply
            .header("cache-control", "private, no-store")
            .header("x-accel-buffering", "no")
            .type("text/event-stream; charset=utf-8")
            .send(result);
        }
        if (success.schema === undefined) return reply.code(success.status).send();
        const problem = check?.(JSON.parse(JSON.stringify(result)));
        if (problem !== undefined) {
          throw new Error(`The answer of ${contract.id} does not match its contract: ${problem}`);
        }
        return reply.code(success.status).send(result);
      },
    });
  };
}

/** Refuses a route that was added without a contract. */
export function requireContracts(api: FastifyInstance): void {
  api.addHook("onRoute", (route) => {
    const methods = [route.method].flat();
    // Fastify adds a HEAD route next to every GET.
    if (methods.every((method) => method === "HEAD" || method === "OPTIONS")) return;
    if (route.config?.contract === undefined)
      throw new Error(`${methods.join(", ")} ${route.url} has no contract`);
  });
}
