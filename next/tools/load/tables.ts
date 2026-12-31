/**
 * Lets 200 tables play at once and reports how long they wait:
 *
 *   node tools/load/tables.ts next=http://127.0.0.1:4820
 *
 * At every table a GM and three players have their screens open, and a display
 * shows the scene: a thousand event streams. Every four seconds or so somebody
 * at a table does something. They mostly roll; they also change a resource,
 * move a token, clear fog and write notes. Everyone reads again what changed
 * on their screen, and the display loads the map when the fog does. What is
 * done does not wait for how long the server takes. Fails when the 95th
 * percentile is over a target.
 *
 * `TABLES`, `SECONDS` and `EVERY` (seconds between two deeds at a table) change
 * the load. It takes about half a minute to set up 200 tables.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { noise } from "../../apps/server/src/testing/images.ts";
import { type Call, ownAddress, read, type Server } from "../parity/accounts.ts";
import { type Kind, P95_TARGETS, runLimited, type Timings } from "./measure.ts";
import { command, expectStatus, publishRules, report } from "./requests.ts";
import { follow } from "./stream.ts";
import { numbers, openTable, type Table } from "./table.ts";

const setting = (name: string, fallback: number) => Number(process.env[name] ?? fallback);
const TABLES = setting("TABLES", 200);
const SECONDS = setting("SECONDS", 45);
const EVERY_MS = setting("EVERY", 4) * 1_000;
/** Is not counted: the first requests find a server that knows nothing yet. */
const WARM_UP_MS = 5_000;
const SHEETS = 3;

/** Beside the requests: until the others' screens and the display show what somebody did. */
type Seen = Kind | "screens" | "token" | "fog";
const TARGETS: Record<Seen, number> = { ...P95_TARGETS, screens: 1_000, token: 1_000, fog: 1_000 };

type Deed = "roll" | "bump" | "token" | "fog" | "note";
/** What happens at a table, over and over. */
const EVENING: readonly Deed[] = [
  ...["roll", "bump", "roll", "token", "roll", "note", "roll", "bump", "token", "roll"],
  ...["roll", "bump", "token", "roll", "fog", "roll", "bump", "roll", "token", "bump"],
] as Deed[];

type Scene = { readonly path: string; readonly tokenId: string; revision: number };
type Playing = Table & {
  readonly scene: Scene;
  /** When something was first on a screen, by what it was. */
  readonly shown: Map<string, number[]>;
  readonly close: () => void;
};

const now = () => performance.now();
const place = () => Number(Math.random().toFixed(4));

class Evening {
  readonly timings: Timings<Seen> = { read: [], write: [], roll: [], screens: [], token: [], fog: [] };
  /** What was done, to find out later when it was seen. */
  readonly #done: { table: Playing; key: string; kind: "screens" | "token" | "fog"; from: number }[] = [];
  /** The sheets whose health is not full: it goes down and up in turns. */
  readonly #hurt = new Set<string>();
  readonly #server: Server;
  #from = Number.POSITIVE_INFINITY;

  constructor(server: Server) {
    this.#server = server;
  }

  /** Counts from now on. */
  start(): void {
    this.#from = now();
  }

  async #timed<T>(kind: Kind, run: () => Promise<T>): Promise<T> {
    const from = now();
    const result = await run();
    if (from >= this.#from) this.timings[kind].push(now() - from);
    return result;
  }

  /** Reads what is on a screen again. What changes during a read is read once after it. */
  #reader(call: Call): (path: string) => Promise<void> {
    const reading = new Map<string, Promise<void>>();
    const waiting = new Map<string, Promise<void>>();
    const start = (path: string): Promise<void> => {
      waiting.delete(path);
      const run = this.#timed("read", () => expectStatus(200, call("GET", path)))
        .then(() => {})
        .finally(() => reading.delete(path));
      reading.set(path, run);
      return run;
    };
    return (path) => {
      const running = reading.get(path);
      if (running === undefined) return start(path);
      const after = waiting.get(path) ?? running.then(() => start(path));
      waiting.set(path, after);
      return after;
    };
  }

  /** Opens the screens of a table: one stream for each person, and the display's. */
  async open(systemVersionId: string, map: string): Promise<Playing> {
    const table = await openTable(this.#server, systemVersionId, SHEETS);
    const [{ call: gm }] = table.people;
    const upload = { name: "Yard", contentType: "image/jpeg", dataBase64: map, ...command() };
    const backgroundFileId = read(
      await expectStatus(201, gm("POST", `${table.path}/images`, upload)),
      "fileId",
    );
    const made = await expectStatus(
      201,
      gm("POST", `${table.path}/scenes`, { backgroundFileId, ...command() }),
    );
    const path = `/scenes/${read(made, "sceneId")}`;
    const token = { label: "Mara", x: 0.5, y: 0.5, size: 0.05, visible: true, imageFileId: null };
    const placed = await expectStatus(
      200,
      gm("POST", `${path}/tokens`, { ...token, expectedSceneRevision: 1, ...command() }),
    );
    const [{ tokenId = "" } = {}] = read(placed, "tokens") as { tokenId?: string }[];
    const scene = { path, tokenId, revision: Number(read(placed, "revision")) };

    const shown = new Map<string, number[]>();
    const show = (key: string) => shown.set(key, [...(shown.get(key) ?? []), now()]);
    const url = `${this.#server.base}/api/v1`;
    const screens = table.people.map(({ call, headers }, index) => {
      const again = this.#reader(call);
      const sheet = table.sheets[index - 1]?.path;
      const paths: Record<string, string | undefined> = {
        roll: `${table.path}/activity?limit=25`,
        content: `${table.path}/content?limit=25`,
        character: sheet ?? `${table.path}/characters?limit=25`,
        ...(index === 0 && { scene: path }),
      };
      return follow(`${url}${table.path}/events`, headers, (event, data) => {
        if (event === "ready") {
          for (const each of Object.values(paths)) if (each !== undefined) this.#check(again(each));
          return;
        }
        const { type, id } = data as { type: string; id: string };
        const changed = paths[type];
        // A player has only their own sheet open.
        if (changed === undefined || (type === "character" && sheet !== undefined && !sheet.endsWith(id)))
          return;
        this.#check(again(changed).then(() => type === "roll" && show(`roll ${id}`)));
      });
    });
    const display = await this.#openDisplay(table, scene, show);
    const streams = [...(await Promise.all(screens)), display];
    const close = () => {
      for (const stream of streams) stream.close();
    };
    return { ...table, scene, shown, close };
  }

  /** A failed read is a failure of the run. */
  #check(reading: Promise<unknown>): void {
    reading.catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
  }

  async #openDisplay({ path, people }: Table, scene: Scene, show: (key: string) => void) {
    const url = `${this.#server.base}/api/v1`;
    const address = ownAddress();
    const { code } = (await expectStatus(201, people[0].call("POST", `${path}/display-codes`))) as {
      code: string;
    };
    const redeemed = await fetch(`${url}/displays/redeem`, {
      method: "POST",
      headers: { ...address, "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const { displayId, secret } = (await redeemed.json()) as { displayId: string; secret: string };
    const headers = { ...address, "x-display-secret": secret };
    let map = "";
    return follow(`${url}/displays/${displayId}${scene.path}/events`, headers, (event, data) => {
      if (event !== "scene") throw new Error(`A display heard ${event}.`);
      const { sceneRevision, imageUrl } = data as { sceneRevision: number; imageUrl: string };
      if (imageUrl === map) return show(`scene ${sceneRevision}`);
      map = imageUrl;
      const loading = fetch(url + imageUrl, { headers }).then(async (answer) => {
        await answer.arrayBuffer();
        // Another map is on its way when this one is out of date.
        if (answer.status === 200) show(`scene ${sceneRevision}`);
        else if (map === imageUrl) throw new Error(`The map answered ${answer.status}.`);
      });
      this.#check(loading);
    });
  }

  /** Somebody at the table does something. */
  async #act(table: Playing, deed: Deed, turn: number): Promise<void> {
    const from = now();
    const done = (kind: "screens" | "token" | "fog", key: string) => {
      if (from >= this.#from) this.#done.push({ table, key, kind, from });
    };
    const [gm, ...players] = table.people;
    const person = table.people[turn % table.people.length] ?? gm;
    if (deed === "roll" || deed === "bump") {
      const index = turn % table.sheets.length;
      const sheet = table.sheets[index];
      const player = players[index];
      if (sheet === undefined || player === undefined) throw new Error("There is no such player.");
      const body = { expectedRevision: sheet.revision, ...command() };
      if (deed === "bump") {
        const direction = this.#hurt.delete(sheet.path) ? "up" : "down";
        if (direction === "down") this.#hurt.add(sheet.path);
        const bump = () => player.call("POST", `${sheet.path}/resources/health/bump`, { ...body, direction });
        sheet.revision = Number(
          read(await this.#timed("write", () => expectStatus(200, bump())), "revision"),
        );
        return;
      }
      const roll = () =>
        player.call("POST", `${sheet.path}/actions/check`, { ...body, inputs: {}, audience: "campaign" });
      const rolled = await this.#timed("roll", () => expectStatus(200, roll()));
      return done("screens", `roll ${read(rolled, "roll", "rollId")}`);
    }
    if (deed === "note") {
      const note = { title: "Note", body: "The bridge is out.", audience: "owner_only", ...command() };
      await this.#timed("write", () => expectStatus(201, person.call("POST", `${table.path}/content`, note)));
      return;
    }
    const { scene } = table;
    const change = { expectedSceneRevision: scene.revision, ...command() };
    const runs = numbers(20).map((step) => ({ x: 0.3 + step / 50, y: place(), r: 0.04 }));
    const edit =
      deed === "token"
        ? () =>
            gm.call("PATCH", `${scene.path}/tokens/${scene.tokenId}`, { x: place(), y: place(), ...change })
        : () => gm.call("POST", `${scene.path}/fog-edits`, { op: { mode: "reveal", runs }, ...change });
    scene.revision = Number(read(await this.#timed("write", () => expectStatus(200, edit())), "revision"));
    done(deed, `scene ${scene.revision}`);
  }

  /** Plays until a moment. Who falls behind does the next thing at once. */
  async play(table: Playing, start: number, until: number): Promise<void> {
    let next = now() + Math.random() * EVERY_MS;
    for (let turn = start; next < until; turn += 1) {
      await sleep(Math.max(0, next - now()));
      await this.#act(table, EVENING[turn % EVENING.length] as Deed, turn);
      next += EVERY_MS * (0.5 + Math.random());
    }
  }

  /** Works out how long everyone waited to see what was done. */
  look(): void {
    for (const { table, key, kind, from } of this.#done) {
      const seen = table.shown.get(key) ?? [];
      const wanted = kind === "screens" ? table.people.length : 1;
      if (seen.length < wanted) throw new Error(`${wanted - seen.length} never saw ${key}.`);
      this.timings[kind].push(...seen.map((at) => at - from));
    }
  }
}

async function measure(server: Server): Promise<Timings<Seen>> {
  const evening = new Evening(server);
  const versionId = await publishRules(server);
  const map = (await noise(2_048, 1_536)).toString("base64");
  const tables: Playing[] = [];
  const opening = numbers(TABLES).map(() => async () => {
    tables.push(await evening.open(versionId, map));
  });
  const from = now();
  await runLimited(opening, 8);
  console.log(`${TABLES} tables sat down in ${((now() - from) / 1_000).toFixed(0)} s.`);

  const until = now() + WARM_UP_MS + SECONDS * 1_000;
  setTimeout(() => evening.start(), WARM_UP_MS);
  await Promise.all(tables.map((table, index) => evening.play(table, index * 7, until)));
  // The last of it is still on its way to the screens.
  await sleep(2_000);
  for (const table of tables) table.close();
  evening.look();
  const { read: reads, write, roll } = evening.timings;
  const each = (times: readonly number[]) => Math.round(times.length / SECONDS);
  console.log(`Each second: ${each([...write, ...roll])} commands and ${each(reads)} reads.`);
  return evening.timings;
}

if (import.meta.main) await report(process.argv.slice(2), measure, TARGETS);
