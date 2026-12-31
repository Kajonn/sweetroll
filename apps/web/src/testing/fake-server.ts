import type { CharacterPlay } from "@sweetroll/contracts";
import { estimate, type SheetChange } from "@sweetroll/rules/estimate";
import { ApiError, type Call } from "../api/call.ts";
import type { SheetCommand } from "../sync/commands.ts";

// One character on a server that behaves as the real one does towards a
// client: revisions, receipts, refusals and lost answers.

type Meta = { expectedRevision: number; idempotencyKey: string };

export function playOf(revision: number, health: number, name = "Rowan"): CharacterPlay {
  return {
    character: { characterId: "c1", name, revision },
    view: {
      sheets: [
        {
          id: "main",
          label: "Main",
          sections: [
            {
              id: "body",
              label: "Body",
              elements: [
                {
                  kind: "resource",
                  id: "e1",
                  resourceId: "health",
                  label: "Health",
                  value: { current: health, max: 10 },
                  min: 0,
                  max: 10,
                  step: 1,
                  resetTo: "max",
                  validations: [],
                },
              ],
            },
          ],
        },
      ],
      derivedValues: {},
      validations: [],
    },
    decks: [],
    applicableRolls: [],
    entryImages: [],
  } as unknown as CharacterPlay;
}

export const healthIn = (play: CharacterPlay | undefined): number | undefined => {
  const element = play?.view.sheets[0]?.sections[0]?.elements[0];
  return element?.kind === "resource" ? element.value.current : undefined;
};

export const hurt = (delta: number): SheetCommand => ({
  kind: "adjustResource",
  resourceId: "health",
  delta,
});

export function fakeServer() {
  let play = playOf(1, 10);
  const receipts = new Map<string, number>();
  const server = {
    /** What happens to a request: `lost` does the work and loses the answer. */
    network: "up" as "up" | "down" | "lost",
    signedIn: true,
    visible: true,
    /** How often a command was carried out. */
    done: 0,
    asked: [] as string[],
    keys: [] as string[],
    /** Holds answers back until it is resolved. */
    gate: Promise.resolve() as Promise<void>,
    health: () => healthIn(play),
    get revision() {
      return play.character.revision;
    },
    /** Someone else changes the character: its health, or with 0 something else. */
    elsewhere(delta: number) {
      change({ kind: "adjustResource", resourceId: "health", delta });
    },
    call: (async (
      route: string,
      input: { params: Record<string, string>; body?: Meta & { delta: number } },
    ) => {
      server.asked.push(route);
      if (server.network === "down") throw new ApiError("unreachable", "No network", 0);
      await server.gate;
      if (!server.signedIn) throw new ApiError("unauthenticated", "Sign in.", 401);
      if (!server.visible) throw new ApiError("not_found", "Not found.", 404);
      const answer = input.body === undefined ? play : command(input.body);
      if (server.network === "lost") throw new ApiError("unreachable", "Timeout", 0);
      return structuredClone(answer);
    }) as unknown as Call,
  };

  function command({ delta, expectedRevision, idempotencyKey }: Meta & { delta: number }) {
    server.keys.push(idempotencyKey);
    const before = receipts.get(idempotencyKey);
    if (before !== undefined) return { characterId: "c1", revision: before };
    const { revision } = play.character;
    if (revision !== expectedRevision) {
      throw new ApiError("conflict", "Someone else was first.", 409, {
        details: { latestRevision: revision },
      });
    }
    if (delta === 0) throw new ApiError("bad_request", "Not zero.", 400);
    server.done += 1;
    change({ kind: "adjustResource", resourceId: "health", delta });
    receipts.set(idempotencyKey, play.character.revision);
    return { characterId: "c1", revision: play.character.revision };
  }

  function change(what: SheetChange) {
    const character = { ...play.character, revision: play.character.revision + 1 };
    play = { ...play, character, view: estimate(play.view, [what]) };
  }

  return server;
}

/** The locks of one browser, shared by its tabs. */
export function fakeLocks(): LockManager {
  const held = new Map<string, Promise<unknown>>();
  return {
    async request(name: string, { signal }: { signal: AbortSignal }, hold: () => Promise<unknown>) {
      while (held.has(name)) await held.get(name);
      if (signal.aborted) throw signal.reason;
      const holding = hold().finally(() => held.delete(name));
      held.set(name, holding);
      await holding;
    },
    query: async () => ({ held: [], pending: [] }),
  } as unknown as LockManager;
}
