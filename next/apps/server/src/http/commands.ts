import type { FastifyReply } from "fastify";
import type { CommandMeta, CommandResult } from "../kernel/command.ts";
import { HttpError } from "./errors.ts";

// Commands carry their idempotency key, and where the aggregate has one the
// expected revision, in the JSON body next to the command's own fields.

export type CommandEnvelope = { idempotencyKey?: string; expectedRevision?: number | null };

/** The command's own fields; of a union, each member's. */
type CommandInput<T> = T extends unknown ? Omit<T, keyof CommandEnvelope> : never;

export function splitCommand<T extends CommandEnvelope>(
  body: T,
  requestId: string,
): { meta: CommandMeta; input: CommandInput<T> } {
  const { idempotencyKey, expectedRevision, ...input } = body;
  const meta: CommandMeta = {
    requestId,
    ...(idempotencyKey !== undefined && { idempotencyKey }),
    ...(expectedRevision != null && { expectedRevision }),
  };
  return { meta, input: input as CommandInput<T> };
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
