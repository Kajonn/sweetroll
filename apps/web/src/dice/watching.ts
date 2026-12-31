import type { Change, TableThrows } from "@sweetroll/contracts";
import { simulationVersion } from "@sweetroll/rules/dice";
import type { Call } from "../api/call.ts";
import { isWatched } from "./watched.ts";
import { startPhysics } from "./physics.ts";
import { POSE } from "./simulation.ts";
import { openStage, type Show } from "./stage.ts";
import { isOurs, soon } from "./throwing.ts";

// The dice that others at the table throw. The stream says that there is a
// throw, one read brings those that this person may see, and this device lets
// them fall as they fall for whoever threw them.

type TableThrow = TableThrows["throws"][number];
type Watched = { landed: Promise<void>; show?: Show; lying?: Float32Array };

/** More at once would only cover each other. */
const MOST = 2;
/** What began longer ago is over. */
const FRESH_MS = 5_000;
/** The throws that are remembered. */
const REMEMBERED = 100;

export type Watching = {
  /** Done when the dice of a roll lie on this screen, and at once when there are none. */
  landed(rollId: string): Promise<void>;
  stop(): void;
};

export function watchThrows({
  call,
  campaignId,
  listen,
}: {
  call: Call;
  campaignId: string;
  listen: (onChange: (change: Change) => void) => () => void;
}): Watching {
  const stopped = new AbortController();
  const known = new Map<string, Watched>();
  let falling = 0;
  let reading: Promise<void> | undefined;
  let again = false;

  async function read(): Promise<void> {
    do {
      again = false;
      const answer = await call(
        "GET /campaigns/{campaignId}/physical-rolls",
        { params: { campaignId } },
        { signal: stopped.signal },
      ).catch(() => undefined);
      if (answer === undefined || stopped.signal.aborted) return;
      const age = Date.parse(answer.serverTime) - performance.now();
      // The oldest first, as they were thrown.
      for (const thrown of answer.throws.toReversed()) {
        if (thrown.settled) settle(thrown.attemptId, thrown.settled);
        else await begin(thrown, Date.parse(thrown.launch.startsAt) - age);
      }
    } while (again);
  }

  async function begin(thrown: TableThrow, startsAt: number): Promise<void> {
    const { attemptId, launch } = thrown;
    if (known.has(attemptId) || (await isOurs(attemptId))) return;
    const isLate = performance.now() - startsAt > FRESH_MS;
    if (isLate || falling >= MOST || launch.version !== simulationVersion || !isWatched()) return;
    falling += 1;
    const watched: Watched = { landed: Promise.resolve() };
    watched.landed = fall(thrown, startsAt, watched).finally(() => {
      falling -= 1;
    });
    known.set(attemptId, watched);
    if (known.size > REMEMBERED) known.delete(known.keys().next().value ?? "");
  }

  async function fall({ dice, launch, color }: TableThrow, startsAt: number, watched: Watched) {
    const [recording, stage] = await Promise.all([
      soon(startPhysics().then((compute) => compute({ dice, launch }))),
      soon(openStage()),
    ]);
    if (!recording || !stage || stopped.signal.aborted) return;
    const show = stage.show({ dice, color, recording, startsAt });
    stopped.signal.addEventListener("abort", show.stop, { once: true });
    watched.show = show;
    if (watched.lying) show.correct(watched.lying);
    await show.landed;
  }

  /** Whoever threw them says how they lie, also if they fell differently here. */
  function settle(attemptId: string, { dice }: NonNullable<TableThrow["settled"]>): void {
    const watched = known.get(attemptId);
    if (watched === undefined || watched.lying) return;
    const lying = new Float32Array(dice.length * POSE);
    for (const [at, { position: p, orientation: q }] of dice.entries())
      lying.set([p.x, p.y, p.z, q.x, q.y, q.z, q.w], at * POSE);
    watched.lying = lying;
    watched.show?.correct(lying);
  }

  const leave = listen(({ type }) => {
    if (type !== "physical_roll" || !isWatched()) return;
    again = true;
    reading ??= read().finally(() => {
      reading = undefined;
    });
  });

  return {
    async landed(rollId) {
      await reading;
      // A throw becomes the roll with its ID.
      await known.get(rollId)?.landed;
    },
    stop() {
      leave();
      stopped.abort();
    },
  };
}
