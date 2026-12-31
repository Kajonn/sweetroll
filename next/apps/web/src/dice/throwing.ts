import type { PreparedThrow, Settlement } from "@sweetroll/contracts";
import { simulationVersion } from "@sweetroll/rules/dice";
import { ApiError } from "../api/call.ts";
import { type Answer, type Order, send, type Thrown } from "../sync/commands.ts";
import { findAction } from "../sync/subject.ts";
import { THROWN } from "./offer.ts";
import { startPhysics } from "./physics.ts";
import type { Recording } from "./recording.ts";
import { POSE } from "./simulation.ts";
import { openStage } from "./stage.ts";
import { isWatched } from "./watched.ts";

// A roll whose dice fall on this device. The server prepares them, this device
// computes how they come to lie, and the server reads the roll from that. When
// anything of it does not work, the ordinary command follows with the same key,
// so there is one roll in any case.

const PREPARE = "POST /characters/{characterId}/physical-rolls";
const COMPLETE = "POST /characters/{characterId}/physical-rolls/{attemptId}/complete";

/** Nobody wants to wait longer until the dice begin to fall, such as when they load slowly. */
const PATIENCE_MS = 5_000;

type Attempt = NonNullable<PreparedThrow["attempt"]>;

/** The throws of this page. It shows them itself, and does not watch them too. */
const ours = new Set<string>();
let preparing: Promise<unknown> = Promise.resolve();
export async function isOurs(attemptId: string): Promise<boolean> {
  await preparing;
  return ours.has(attemptId);
}

/** Loads what the next throw needs. Whoever throws finds out when it does not work. */
export function prepare(): void {
  if (!isWatched()) return;
  startPhysics().catch(() => {});
  openStage().catch(() => {});
}

function isRoll({ command, play }: Order): boolean {
  if (command.kind !== "act") return command.kind === "push";
  const action = play && findAction(play.view, command.actionId, command.entryId);
  return action === undefined || action.actionKind === "roll";
}

/** Sends a roll, with dice that fall. `shows`: the person wants to see them. */
export async function throwDice(order: Order, shows: boolean): Promise<Answer> {
  const watched = shows && isWatched();
  const atTable = Boolean(order.play?.character.campaign);
  let { thrown } = order;
  // At home nobody else would see dice that the person does not want to see.
  if (!isRoll(order) || !(thrown || atTable || watched)) return send(order);
  try {
    if (thrown === undefined) {
      // They load while the server prepares the throw.
      startPhysics().catch(() => {});
      if (watched) openStage().catch(() => {});
      const attempt = await askFor(order);
      thrown = attempt && (await fall(attempt, order, watched));
      if (thrown === undefined) return send(order);
      await order.keep(thrown);
    }
    const { call, characterId } = order;
    const { attemptId, settlement } = thrown;
    return await call(COMPLETE, { params: { characterId, attemptId }, body: settlement });
  } catch (error) {
    // It may have reached the server, so the same is said again later.
    if (!(error instanceof ApiError) || error.passing || error.status === 401) throw error;
    return send(order);
  }
}

async function askFor({ call, characterId, command, meta }: Order): Promise<Attempt | undefined> {
  if (command.kind !== "act" && command.kind !== "push") return undefined;
  const { kind, ...how } = command;
  const asking = call(PREPARE, {
    params: { characterId },
    body:
      command.kind === "push"
        ? { kind: "pushRoll", parentRollId: command.rollId, ...meta }
        : { inputs: {}, ...(how as Omit<typeof command, "kind">), kind: "executeAction", ...meta },
  }).then(({ attempt }) => {
    if (attempt) ours.add(attempt.attemptId);
    return attempt ?? undefined;
  });
  preparing = asking.catch(() => {});
  return asking;
}

/** Undefined when the dice cannot fall here. */
async function fall(attempt: Attempt, { left }: Order, watched: boolean): Promise<Thrown | undefined> {
  if (attempt.launch.version !== simulationVersion) return undefined;
  const recording = await soon(startPhysics().then((compute) => compute(attempt)));
  if (recording === undefined) return undefined;
  if (watched && !left.aborted) {
    const stage = await soon(openStage());
    const { dice, color } = attempt;
    const show = stage?.show({ dice, color, recording, startsAt: performance.now() });
    dispatchEvent(new Event(THROWN));
    if (show) left.addEventListener("abort", show.stop, { once: true });
    await show?.landed;
  }
  return { attemptId: attempt.attemptId, settlement: settlementOf(attempt, recording) };
}

/** Undefined when it fails or does not come in time. */
export function soon<Result>(coming: Promise<Result>): Promise<Result | undefined> {
  return new Promise((resolve) => {
    const late = setTimeout(() => resolve(undefined), PATIENCE_MS);
    coming
      .catch(() => undefined)
      .then((result) => {
        clearTimeout(late);
        resolve(result);
      });
  });
}

function settlementOf({ dice }: Attempt, { poses, ticks, faces }: Recording): Settlement {
  const end = poses.subarray(ticks * dice.length * POSE);
  return {
    tick: ticks,
    dice: dice.map(({ id }, at) => {
      const [x = 0, y = 0, z = 0, qx = 0, qy = 0, qz = 0, qw = 0] = end.subarray(at * POSE);
      return {
        id,
        value: faces[at] ?? 0,
        position: { x, y, z },
        orientation: { x: qx, y: qy, z: qz, w: qw },
      };
    }),
  };
}
