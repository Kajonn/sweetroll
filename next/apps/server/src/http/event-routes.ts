import { eventRoutes } from "@sweetroll/contracts";
import type { ErrorReporter } from "@sweetroll/rules";
import type { FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { campaignHearing } from "../features/campaigns/hearing.ts";
import { characterHearing } from "../features/characters/hearing.ts";
import type { Principal } from "../kernel/principal.ts";
import { openChangeStream } from "./change-stream.ts";
import type { Mount } from "./router.ts";
import type { Holder, Streams } from "./streams.ts";

/** A few tabs on a few devices, and room for connections whose end nobody noticed yet. */
const STREAMS_PER_PERSON = 20;

export function registerEventRoutes(
  mount: Mount,
  { pool, streams, reportError }: { pool: Pool; streams: Streams; reportError: ErrorReporter },
): void {
  const holderOf = ({ userId }: Principal, { credentialId }: FastifyRequest): Holder => ({
    key: `user:${userId}`,
    limit: STREAMS_PER_PERSON,
    credentialId,
  });

  mount(eventRoutes.streamCampaignEvents, ({ principal, params, request }) => {
    const find = () => campaignHearing(pool, principal, params.campaignId);
    const topic = `campaign:${params.campaignId.toLowerCase()}` as const;
    return openChangeStream(streams, holderOf(principal, request), topic, find, reportError);
  });
  mount(eventRoutes.streamCharacterEvents, ({ principal, params, request }) => {
    const find = () => characterHearing(pool, principal, params.characterId);
    const topic = `character:${params.characterId.toLowerCase()}` as const;
    return openChangeStream(streams, holderOf(principal, request), topic, find, reportError);
  });
}
