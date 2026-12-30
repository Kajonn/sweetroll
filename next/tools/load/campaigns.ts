/**
 * Sends the load of a campaign evening to one or more servers and reports how
 * long they took:
 *
 *   node tools/load/campaigns.ts old=http://127.0.0.1:4810 next=http://127.0.0.1:4820
 *
 * A GM and three players share eight characters. Together they read the
 * campaign and its sheets 120 times, write 12 notes, change a resource 32
 * times and roll 64 times, 8 requests at a time. That is repeated at six
 * tables, one after the other. Fails when the 95th percentile is over a target.
 */
import { type Call, openAccount, read, type Server } from "../parity/accounts.ts";
import { type Kind, runLimited, type Timings } from "./measure.ts";
import { command, expectStatus, noTimings, publishRules, report } from "./requests.ts";

const TABLES = 6;
const PLAYERS = 3;
const SHEETS = 8;
const READS = 30;
const NOTES = 3;
const BUMPS = 4;
const ROLLS = 2;
const AT_ONCE = 8;
/** What a campaign command may take; stricter than the product spec. */
const TARGETS: Record<Kind, number> = { read: 100, write: 100, roll: 100 };

const SCOPES = ["campaigns:read", "campaigns:write", "characters:read", "characters:write"];

type Table = {
  readonly path: string;
  /** The GM comes first. */
  readonly people: readonly Call[];
  readonly sheets: { readonly path: string; revision: number }[];
};

const numbers = (count: number) => Array.from({ length: count }, (_, index) => index);

async function openTable(server: Server, systemVersionId: string): Promise<Table> {
  const [gm, ...players] = (await Promise.all(
    numbers(1 + PLAYERS).map(() => openAccount(server, SCOPES)),
  )) as [Call, ...Call[]];
  const campaign = { systemVersionId, title: "Load", ...command() };
  const created = await expectStatus(201, gm("POST", "/campaigns", campaign));
  const campaignId = read(created, "campaignId");
  const path = `/campaigns/${campaignId}`;
  const send = async (wanted: number, below: string, body: object) => {
    const expectedCampaignRevision = read(await expectStatus(200, gm("GET", path)), "revision");
    return expectStatus(
      wanted,
      gm("POST", path + below, { ...body, expectedCampaignRevision, ...command() }),
    );
  };
  for (const player of players) {
    const token = read(await send(201, "/invitations", { intendedRole: "player" }), "token");
    const review = await expectStatus(200, player("POST", "/invitations/review", { token }));
    const acceptance = {
      campaignId,
      token,
      expectedInvitationRevision: read(review, "invitationRevision"),
      reviewedAccessRevision: read(review, "accessRevision"),
      ...command(),
    };
    await expectStatus(200, player("POST", "/invitations/accept", acceptance));
  }
  const { members } = (await expectStatus(200, gm("GET", `${path}/members`))) as {
    members: { userId: string }[];
  };
  const controllerUserIds = members.map(({ userId }) => userId);
  const sheets = [];
  for (const index of numbers(SHEETS)) {
    const sheet = { name: `Sheet ${index}`, entityDefinitionId: "character" };
    const made = await send(201, "/characters", sheet);
    const characterId = read(made, "characterId");
    const expectedCharacterRevision = read(made, "revision");
    const assigned = { controllerUserIds, expectedCharacterRevision };
    const revision = Number(read(await send(200, `/characters/${characterId}/assign`, assigned), "revision"));
    sheets.push({ path: `/characters/${characterId}`, revision });
  }
  return { path, people: [gm, ...players], sheets };
}

type Job = () => Promise<void>;

/** Runs the jobs and notes how long each took. */
const timed = (jobs: readonly Job[], times: number[]) =>
  runLimited(
    jobs.map((job) => async () => {
      const from = performance.now();
      await job();
      times.push(performance.now() - from);
    }),
    AT_ONCE,
  );

const readJobs = ({ path, people, sheets }: Table, rounds: number): Job[] =>
  numbers(rounds).flatMap((round) =>
    people.map((call, index) => async () => {
      const lists = [
        "",
        "/members?limit=25",
        "/content?limit=25",
        "/characters?limit=25",
        "/activity?limit=25",
      ];
      const below = lists[round % 6];
      const sheet = sheets[(index + round) % SHEETS]?.path ?? "";
      await expectStatus(200, call("GET", below === undefined ? sheet : path + below));
    }),
  );

async function playEvening(table: Table, timings: Timings): Promise<void> {
  const { path, people, sheets } = table;
  await timed(readJobs(table, READS), timings.read);
  const notes = numbers(NOTES).flatMap(() =>
    people.map((call, index) => async () => {
      const audience = index === 0 ? "all_players" : "owner_only";
      const note = { title: "Note", body: "The bridge is out.", audience, ...command() };
      await expectStatus(201, call("POST", `${path}/content`, note));
    }),
  );
  await timed(notes, timings.write);
  const person = (index: number) => people[index % people.length] as Call;
  for (const round of numbers(BUMPS)) {
    const bumps = sheets.map((sheet, index) => async () => {
      const body = { direction: "down", expectedRevision: sheet.revision, ...command() };
      await expectStatus(200, person(round + index)("POST", `${sheet.path}/resources/health/bump`, body));
      sheet.revision += 1;
    });
    await timed(bumps, timings.write);
  }
  const rolls = numbers(ROLLS).flatMap(() =>
    sheets.flatMap((sheet) =>
      people.map((call) => async () => {
        const body = {
          inputs: { bonus: 1 },
          audience: "campaign",
          expectedRevision: sheet.revision,
          ...command(),
        };
        await expectStatus(200, call("POST", `${sheet.path}/actions/check`, body));
      }),
    ),
  );
  await timed(rolls, timings.roll);
}

async function measure(server: Server): Promise<Timings> {
  const versionId = await publishRules(server);
  const timings = noTimings();
  // One table more than is counted, so that both servers are measured warm.
  await playEvening(await openTable(server, versionId), noTimings());
  for (const _table of numbers(TABLES)) await playEvening(await openTable(server, versionId), timings);
  return timings;
}

if (import.meta.main) await report(process.argv.slice(2), measure, TARGETS);
