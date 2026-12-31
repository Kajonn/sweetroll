import type { FastifyReply } from "fastify";
import type { CommandMeta, CommandResult } from "../kernel/command.ts";
import { HttpError } from "./errors.ts";

// Commands carry their idempotency key, and where the aggregate has one the
// expected revision, in the JSON body next to the command's own fields. In a
// campaign the revision has the name of what it is of.

/** What a command sends besides its own fields, when its revision goes by the name `Revision`. */
export type CommandEnvelope<Revision extends string = "expectedRevision"> = {
  readonly idempotencyKey?: string;
} & { readonly [Name in Revision]?: number | null };

/** The command's own fields; of a union, each member's. */
type CommandInput<T, Revision extends string> = T extends unknown
  ? Omit<T, "idempotencyKey" | Revision>
  : never;

export function splitCommand<T extends object, Revision extends string = "expectedRevision">(
  body: T & CommandEnvelope<NoInfer<Revision>>,
  requestId: string,
  revision: Revision = "expectedRevision" as Revision,
): { meta: CommandMeta; input: CommandInput<T, Revision> } {
  const {
    idempotencyKey,
    [revision]: named,
    ...input
  } = body as { idempotencyKey?: string } & Record<string, unknown>;
  const expectedRevision = named as number | null | undefined;
  const meta: CommandMeta = {
    requestId,
    ...(idempotencyKey !== undefined && { idempotencyKey }),
    ...(expectedRevision != null && { expectedRevision }),
  };
  return { meta, input: input as CommandInput<T, Revision> };
}

/** What a read found, or `not_found` thrown as an HTTP error. */
export function found<T>(value: T | undefined): T {
  if (value === undefined) throw new HttpError("not_found", "Not found.");
  return value;
}

/** The result of a command that succeeded, or its failure thrown as an HTTP error. */
export function commandResult<R>(reply: FastifyReply, outcome: CommandResult<R>): R {
  if (!outcome.ok) throw new HttpError(outcome.code, outcome.message, outcome.details);
  if (outcome.replayed) reply.header("idempotent-replay", "true");
  return outcome.result;
}
