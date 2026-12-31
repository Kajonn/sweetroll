import { randomBytes, randomUUID } from "node:crypto";
import type { CharacterCommandResult, PreparedThrow, Settlement } from "@sweetroll/contracts";
import {
  createDiceLaunch,
  type DiceLaunch,
  type PhysicalDie,
  PhysicalDraws,
  settledValues,
} from "@sweetroll/rules/dice";
import type { RollAudienceV1 } from "@sweetroll/rules/documents";
import type { PoolClient } from "pg";
import { readPreferences } from "../../identity/preferences.ts";
import { type Announcement, announce } from "../../kernel/changes.ts";
import {
  type CommandMeta,
  type CommandResult,
  failure,
  reject,
  staleRevision,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import { inputHash } from "../../kernel/receipts.ts";
import { withTransaction } from "../../platform/transactions.ts";
import { audienceOf } from "../../policy/campaigns.ts";
import { notFound } from "../systems/services.ts";
import { play, refuseArchived, type Step } from "./play.ts";
import type { FoundCharacter } from "./records.ts";
import { type CharacterAction, pushRoll, runAction } from "./rolls.ts";
import { type CharacterServices, rulesFailure } from "./services.ts";
import { openCharacter } from "./sheet.ts";

// Throws of simulated dice. The server tries the roll out to see which dice it
// takes and decides how they are thrown. Everyone who may see the roll lets the
// same dice fall. Whoever threw them sends how they lie, and the throw becomes
// the roll with the same ID, by the same path as every other roll.

const LIFETIME_MS = 60_000;
/** Time for the others to hear of a throw before it begins. */
const HEAD_START_MS = 200;

/** What is to be thrown: an action, or the push of a roll. */
export type Wanted =
  | ({ readonly kind: "executeAction" } & CharacterAction)
  | { readonly kind: "pushRoll"; readonly parentRollId: string };

type Throw = {
  readonly id: string;
  readonly campaign_id: string | null;
  readonly idempotency_key: string;
  readonly input_hash: string;
  readonly wanted: Wanted;
  readonly expected_revision: number;
  readonly dice: PhysicalDie[];
  readonly launch: DiceLaunch;
  readonly color: string;
  readonly audience: RollAudienceV1;
  readonly private_to: string;
  readonly expires_at: Date;
};

type Rolling<Extra> = Step<Extra, CharacterCommandResult>;

/** Continues with the step that rolls what is wanted, whatever it needs to know. */
function withStep<Result>(
  wanted: Wanted,
  throwId: string,
  then: <Extra>(step: Rolling<Extra>) => Result,
): Result {
  if (wanted.kind === "pushRoll") return then(pushRoll(wanted.parentRollId, throwId));
  const { kind: _kind, ...action } = wanted;
  return then(runAction(action, throwId));
}

/** For who may see the roll. At home nobody else watches. */
const throwChanged = ({ id, campaign_id, audience, private_to }: Throw): Announcement[] =>
  campaign_id === null
    ? []
    : [
        {
          topic: `campaign:${campaign_id}`,
          type: "physical_roll",
          id,
          to: audienceOf("roll", audience, { ownerId: private_to }),
        },
      ];

const preparedJson = (thrown: Throw | null, now: Date): PreparedThrow => ({
  attempt: thrown && {
    attemptId: thrown.id,
    audience: thrown.audience,
    color: thrown.color,
    expiresAt: thrown.expires_at.toISOString(),
    dice: thrown.dice,
    launch: thrown.launch,
  },
  serverTime: now.toISOString(),
});

type Rehearsed = Pick<Throw, "dice" | "audience" | "private_to">;

/** Tries the roll out without keeping anything. Null when its dice cannot be simulated. */
async function rehearse<Extra>(
  tx: PoolClient,
  services: CharacterServices,
  character: FoundCharacter,
  userId: string,
  step: Rolling<Extra>,
): Promise<CommandResult<Rehearsed | null>> {
  const { composition, entityDefinitionId, state } = character;
  const rules = await services.runtime.prepareResolve({
    versionId: composition.systemVersionId,
    extensions: composition.extensions,
    entityId: entityDefinitionId,
  });
  if (!rules.ok) return rulesFailure(rules.error);
  const extra = await step.load(tx, character, { rules: rules.value, userId });
  if (extra === undefined) return notFound;
  const intent = step.intent(extra);
  if (!("kind" in intent)) return failure(intent.code, intent.message, intent.details);
  const draws = new PhysicalDraws();
  const outcome = rules.value({ state, intent: withDraws(intent, draws) });
  const ties = step.roll?.ties(extra);
  // What goes wrong once a die has fallen can depend on the die, so the real roll decides.
  if (!outcome.ok && draws.supported && draws.dice.length === 0) return rulesFailure(outcome.error);
  const result =
    outcome.ok && outcome.value.roll !== null && draws.complete && ties !== undefined
      ? { dice: draws.dice, audience: ties.audience, private_to: ties.pushes?.privateTo ?? userId }
      : null;
  return { ok: true, replayed: false, result };
}

type Intent = Exclude<ReturnType<Rolling<never>["intent"]>, { readonly ok: false }>;

const withDraws = (intent: Intent, draws: PhysicalDraws): Intent =>
  intent.kind === "action" || intent.kind === "push" ? { ...intent, physical: draws } : intent;

/**
 * Prepares a throw. The same request again gets the same throw. Nothing is
 * kept under the key as an answer, so that the client can send the ordinary
 * command with it when the throw cannot be finished.
 */
export async function prepareThrow(
  services: CharacterServices,
  principal: Principal,
  characterId: string,
  wanted: Wanted,
  meta: CommandMeta,
): Promise<CommandResult<PreparedThrow>> {
  const { userId } = principal;
  const { idempotencyKey = "", expectedRevision = 0 } = meta;
  const hash = inputHash("character.throw", { characterId, wanted, expectedRevision });
  return withTransaction(services.pool, async (tx): Promise<CommandResult<PreparedThrow>> => {
    const now = services.kernel.now?.() ?? new Date();
    const answer = (thrown: Throw | null, replayed = false) =>
      ({ ok: true, replayed, result: preparedJson(thrown, now) }) as const;

    const character = await openCharacter(tx, principal, characterId, "change");
    if (character === undefined) return notFound;
    if (!services.simulatedDice) return answer(null);
    const archived = refuseArchived(character);
    if (archived !== undefined) return failure(archived.code, archived.message);
    if (character.revision !== expectedRevision) {
      const { code, message, details } = staleRevision(character.revision);
      return failure(code, message, details);
    }

    const throwId = randomUUID();
    const tried = await withStep(wanted, throwId, (step) => rehearse(tx, services, character, userId, step));
    if (!tried.ok) return tried;
    if (tried.result === null) return answer(null);
    const { dice, audience, private_to } = tried.result;
    const startsAt = new Date(now.getTime() + HEAD_START_MS);
    const launch = createDiceLaunch(dice.length, randomBytes(4).readUInt32LE(), startsAt);
    const { rows: people } = await tx.query<{ preferences: unknown }>(
      "SELECT preferences FROM users WHERE id = $1",
      [userId],
    );
    const { rows: added } = await tx.query<Throw>(
      `INSERT INTO throws (id, character_id, campaign_id, actor_id, idempotency_key, input_hash, wanted,
                           expected_revision, dice, launch, color, audience, private_to, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       ON CONFLICT (actor_id, idempotency_key) DO NOTHING RETURNING *`,
      [
        throwId,
        character.characterId,
        character.placement?.campaignId ?? null,
        userId,
        idempotencyKey,
        hash,
        JSON.stringify(wanted),
        expectedRevision,
        JSON.stringify(dice),
        JSON.stringify(launch),
        readPreferences(people[0]?.preferences).diceColor,
        audience,
        private_to,
        new Date(now.getTime() + LIFETIME_MS),
      ],
    );
    if (added[0] !== undefined) {
      await announce(tx, throwChanged(added[0]));
      return answer(added[0]);
    }
    const { rows } = await tx.query<Throw>(
      "SELECT * FROM throws WHERE actor_id = $1 AND idempotency_key = $2",
      [userId, idempotencyKey],
    );
    const before = rows[0];
    if (before?.input_hash !== hash) {
      return failure("idempotency_mismatch", "This idempotency key was already used with different input.");
    }
    if (before.expires_at <= now) return tooLate;
    return answer(before, true);
  });
}

const tooLate = failure("conflict", "The throw took too long. Roll again.");

/** Rolls with the dice as they lie, under the key that the throw was prepared with. */
export async function settleThrow(
  services: CharacterServices,
  principal: Principal,
  { characterId, throwId }: { readonly characterId: string; readonly throwId: string },
  settlement: Settlement,
  requestId: string,
): Promise<CommandResult<CharacterCommandResult>> {
  const { rows } = await services.pool.query<Throw>(
    "SELECT * FROM throws WHERE id = $1 AND actor_id = $2 AND character_id = $3",
    [throwId, principal.userId, characterId],
  );
  const thrown = rows[0];
  if (thrown === undefined) return notFound;
  const values = settledValues(thrown.dice, settlement.dice);
  if (values === null)
    return failure("bad_request", "These are not the dice of this throw, or not how they lie.");
  const draws = new PhysicalDraws(thrown.dice, values);
  const meta = {
    idempotencyKey: thrown.idempotency_key,
    expectedRevision: thrown.expected_revision,
    requestId,
  };
  return withStep(thrown.wanted, thrown.id, (step) =>
    play(services, principal, characterId, settled(step, thrown, settlement, draws), meta),
  );
}

/** The step that rolls, with these dice instead of the server's. */
function settled<Extra>(
  step: Rolling<Extra>,
  thrown: Throw,
  settlement: Settlement,
  draws: PhysicalDraws,
): Rolling<Extra> {
  return {
    ...step,
    kind: "character.throw",
    // Not what the ordinary command has, so that a key counts for one of them.
    input: { throwId: thrown.id, settlement },
    async load(tx, character, context) {
      const there = character.placement?.campaignId ?? null;
      return there === thrown.campaign_id ? step.load(tx, character, context) : undefined;
    },
    intent(extra) {
      const intent = step.intent(extra);
      return "kind" in intent ? withDraws(intent, draws) : intent;
    },
    async alsoSave(tx, at) {
      // Something that the roll is made against is not as it was, and it takes other dice.
      if (!draws.complete) return reject("conflict", "The roll takes other dice by now. Roll again.");
      const { rowCount } = await tx.query(
        "UPDATE throws SET settled = $2 WHERE id = $1 AND settled IS NULL AND expires_at > $3",
        [thrown.id, JSON.stringify(settlement), at],
      );
      return rowCount === 1 ? undefined : reject("conflict", tooLate.message);
    },
    alsoAnnounce: throwChanged(thrown),
  };
}
