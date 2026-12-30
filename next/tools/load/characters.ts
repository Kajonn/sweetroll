/**
 * Sends the load of a busy evening with characters to one or more servers and
 * reports how long they took:
 *
 *   node tools/load/characters.ts old=http://127.0.0.1:4810 next=http://127.0.0.1:4820
 *
 * 50 people have one character each. Together they read their sheets 500
 * times, change a resource 200 times and roll 200 times, 8 people at a time.
 * The servers are measured one after the other, so that they do not slow each
 * other down. Fails when the 95th percentile is over a target of the product spec.
 */
import { type Call, openAccount, read, type Server } from "../parity/accounts.ts";
import { type Kind, P95_TARGETS, runLimited, type Timings } from "./measure.ts";
import { command, expectStatus, noTimings, publishRules, report } from "./requests.ts";

const PEOPLE = 50;
const AT_ONCE = 8;
/** What one person does, in this order: 10 reads, 4 changes and 4 rolls. */
const EVENING: readonly Kind[] = [
  "read",
  "read",
  ...Array.from({ length: 4 }, (): Kind[] => ["read", "write", "read", "roll"]).flat(),
];

type Player = { readonly call: Call; readonly path: string };

async function createPlayer(server: Server, systemVersionId: string): Promise<Player> {
  const call = await openAccount(server, ["characters:read", "characters:write"]);
  const character = { systemVersionId, entityDefinitionId: "character", name: "Load", ...command() };
  const created = await expectStatus(201, call("POST", "/characters", character));
  return { call, path: `/characters/${read(created, "characterId")}` };
}

async function playEvening({ call, path }: Player, plan: readonly Kind[], timings: Timings) {
  let revision: unknown = 1;
  let direction = "down";
  for (const kind of plan) {
    const from = performance.now();
    if (kind === "read") {
      await expectStatus(200, call("GET", path));
    } else {
      const what = kind === "write" ? "resources/health/bump" : "actions/check";
      const change = kind === "write" ? { direction } : {};
      const body = { ...change, expectedRevision: revision, ...command() };
      revision = read(await expectStatus(200, call("POST", `${path}/${what}`, body)), "revision");
      if (kind === "write") direction = direction === "down" ? "up" : "down";
    }
    timings[kind].push(performance.now() - from);
  }
}

async function measure(server: Server): Promise<Timings> {
  const versionId = await publishRules(server);
  const players: Player[] = [];
  await runLimited(
    Array.from({ length: PEOPLE }, () => async () => {
      players.push(await createPlayer(server, versionId));
    }),
    AT_ONCE,
  );
  const playAll = (plan: readonly Kind[], timings: Timings) =>
    runLimited(
      players.map((player) => () => playEvening(player, plan, timings)),
      AT_ONCE,
    );
  // Once around without counting, so that both servers are measured warm.
  await playAll(["read"], noTimings());
  const counted = noTimings();
  await playAll(EVENING, counted);
  return counted;
}

if (import.meta.main) await report(process.argv.slice(2), measure, P95_TARGETS);
