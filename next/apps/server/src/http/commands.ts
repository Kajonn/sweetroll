import type { FastifyReply } from "fastify";
import type { CommandMeta, CommandResult } from "../kernel/command.ts";
import { HttpError } from "./errors.ts";

// Commands carry their idempotency key, and where the aggregate has one the
// expected revision, in the JSON body next to the command's own fields.

export type CommandEnvelope = { idempotencyKey?: string; expectedRevision?: number };

export function splitCommand<T extends CommandEnvelope>(
  body: T,
  requestId: string,
): { meta: CommandMeta; input: Omit<T, keyof CommandEnvelope> } {
  const { idempotencyKey, expectedRevision, ...input } = body;
  const meta: CommandMeta = {
    requestId,
    ...(idempotencyKey !== undefined && { idempotencyKey }),
    ...(expectedRevision !== undefined && { expectedRevision }),
  };
  return { meta, input };
}

/** The result of a command that succeeded, or its failure thrown as an HTTP error. */
export function commandResult<R>(reply: FastifyReply, outcome: CommandResult<R>): R {
  if (!outcome.ok) throw new HttpError(outcome.code, outcome.message, outcome.details);
  if (outcome.replayed) reply.header("idempotent-replay", "true");
  return outcome.result;
}
