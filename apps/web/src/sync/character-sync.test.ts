import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/call.ts";
import { fakeLocks, fakeServer, healthIn, hurt } from "../testing/fake-server.ts";
import { type CharacterSync, createCharacterSync } from "./character-sync.ts";
import { send } from "./commands.ts";
import { EMPTY } from "./record.ts";
import { type AccountStore, deleteStore, openStore } from "./store.ts";

const ACCOUNT = "ada";
let server: ReturnType<typeof fakeServer>;
let locks: LockManager;
let online: boolean;
const open: { sync: CharacterSync; store: Promise<AccountStore> }[] = [];

/** Opens the character as one more tab of the browser. */
function tab(over: Partial<Parameters<typeof createCharacterSync>[0]> = {}): CharacterSync {
  const store = openStore(ACCOUNT);
  const sync = createCharacterSync({
    characterId: "c1",
    call: server.call,
    openStore: () => store,
    locks,
    isOnline: () => online,
    ...over,
  });
  open.push({ sync, store });
  return sync;
}

/** A tab that shows what the server has and may edit. */
async function editing(over?: Parameters<typeof tab>[0]): Promise<CharacterSync> {
  const sync = tab(over);
  await sync.refresh();
  await until(() => sync.get().readOnly === undefined);
  return sync;
}

const until = (check: () => boolean) => vi.waitFor(() => expect(check()).toBe(true), { interval: 2 });
const isSaved = (sync: CharacterSync) =>
  until(() => sync.get().sync === "saved" && !sync.get().waiting.length);

async function goOffline(sync: CharacterSync) {
  online = false;
  server.network = "down";
  await sync.refresh();
}
function goOnline(...syncs: CharacterSync[]) {
  online = true;
  server.network = "up";
  for (const sync of syncs) sync.wake();
}

beforeEach(() => {
  server = fakeServer();
  locks = fakeLocks();
  online = true;
});

afterEach(async () => {
  vi.useRealTimers();
  for (const { sync, store } of open.splice(0)) {
    sync.stop();
    (await store.catch(() => undefined))?.close();
  }
  await deleteStore(ACCOUNT);
});

describe("a sheet", () => {
  it("loads, saves a change and reads what the rules make of it", async () => {
    const sync = tab();
    expect(sync.get()).toMatchObject({ sync: "loading", readOnly: "starting", play: undefined });
    await sync.refresh();
    await until(() => sync.get().readOnly === undefined);
    expect(sync.get().sync).toBe("saved");

    let pass = () => {};
    server.gate = new Promise((resolve) => (pass = resolve));
    expect(await sync.run(hurt(-3))).toBe(true);
    expect(healthIn(sync.get().play)).toBe(7);
    await until(() => sync.get().sync === "saving");
    pass();
    await isSaved(sync);
    await until(() => sync.get().play?.character.revision === 2);
    expect(server.asked.filter((route) => route.startsWith("GET"))).toHaveLength(2);
  });

  it("tells of the answer to a command", async () => {
    const sync = await editing();
    const heard = vi.fn();
    sync.onAnswer(heard);
    await sync.run(hurt(-1));
    await until(() => heard.mock.calls.length === 1);
    expect(heard).toHaveBeenCalledWith(hurt(-1), { characterId: "c1", revision: 2 });
  });

  it("reads once more when the network came back during a read that fails", async () => {
    const sync = await editing();
    server.network = "down";
    const failing = sync.refresh();
    server.elsewhere(-2);
    goOnline(sync);
    await failing;
    expect(healthIn(sync.get().play)).toBe(8);
    expect(sync.get().sync).toBe("saved");
  });

  it("opens without a network with what was there, keeps changes and sends them in order", async () => {
    const first = await editing();
    first.stop();
    server.network = "down";
    online = false;
    const sync = tab();
    await until(() => sync.get().readOnly === undefined);
    expect(healthIn(sync.get().play)).toBe(10);
    await sync.run(hurt(-3));
    await sync.run(hurt(1));
    expect(sync.get()).toMatchObject({ sync: "pending", waiting: [{}, {}] });
    expect(healthIn(sync.get().play)).toBe(8);

    // The page is closed and opened again before the network is back.
    sync.stop();
    const later = tab();
    await until(() => later.get().readOnly === undefined);
    expect(healthIn(later.get().play)).toBe(8);
    goOnline(later);
    await isSaved(later);
    expect(server.health()).toBe(8);
    expect(server.done).toBe(2);
  });

  it("does not repeat a change whose answer was lost", async () => {
    const sync = await editing();
    server.network = "lost";
    await sync.run(hurt(-4));
    await until(() => sync.get().sync === "confirming");
    expect(healthIn(sync.get().play)).toBe(6);
    server.network = "up";
    sync.wake();
    await isSaved(sync);
    expect(server.keys).toHaveLength(2);
    expect(new Set(server.keys).size).toBe(1);
    expect(server.done).toBe(1);
    expect(server.health()).toBe(6);
  });

  it("tells again how the dice fell when that answer was lost, also after it was opened anew", async () => {
    const thrown = { attemptId: "a1", settlement: { tick: 60, dice: [] } };
    const told: unknown[] = [];
    const answers = Promise.withResolvers<never>();
    // The answer can fail before the sheet starts to wait for it.
    answers.promise.catch(() => undefined);
    const first = await editing({
      send: async (order) => {
        told.push(order.thrown);
        await order.keep(thrown);
        return answers.promise;
      },
    });
    void first.run(hurt(-1));
    await until(() => told.length === 1);
    first.stop();
    answers.reject(new ApiError("unreachable", "", 0));

    const again = await editing({
      send: (order) => {
        told.push(order.thrown);
        return send(order);
      },
    });
    await isSaved(again);
    expect(told).toEqual([undefined, thrown]);
  });

  it("still sends what was asked for when it is left", async () => {
    const sync = await editing();
    void sync.run(hurt(-1));
    void sync.run(hurt(-1));
    void sync.run(hurt(-1));
    sync.stop();
    await until(() => server.revision === 4);

    // Whoever opens it again at once goes on with the rest, and may edit.
    const again = await editing();
    await again.run(hurt(-1));
    await again.run(hurt(-1));
    again.stop();
    const last = await editing();
    await isSaved(last);
    await until(() => healthIn(last.get().play) === 5);
    expect(server.revision).toBe(6);
  });

  it("tries again by itself, less and less often", async () => {
    const sync = await editing();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    server.network = "lost";
    await sync.run(hurt(-1));
    await vi.waitUntil(() => vi.getTimerCount() > 0 && server.keys.length === 1);
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.waitUntil(() => server.keys.length === 2 && vi.getTimerCount() > 0);
    await vi.advanceTimersByTimeAsync(900);
    expect(server.keys).toHaveLength(2);
    server.network = "up";
    await vi.advanceTimersByTimeAsync(1_100);
    await vi.waitUntil(() => sync.get().sync === "saved");
    expect(server.done).toBe(1);
  });
});

describe("a change that the server refuses", () => {
  it("waits for a decision when someone else was first, and holds the others back", async () => {
    const sync = await editing();
    await goOffline(sync);
    await sync.run(hurt(-3));
    await sync.run(hurt(-1));
    server.elsewhere(-5);
    goOnline(sync);
    await until(() => sync.get().sync === "review");
    expect(sync.get().review).toMatchObject({ command: hurt(-3), refused: { reason: "changed" } });
    // What someone else did shows, and what was refused does not.
    expect(healthIn(sync.get().play)).toBe(4);
    expect(server.done).toBe(0);

    await sync.retry(sync.get().review?.id ?? "");
    await isSaved(sync);
    expect(server.health()).toBe(1);
    expect(new Set(server.keys).size).toBe(3);
  });

  it("is sent again by itself when someone else changed something else", async () => {
    const sync = await editing();
    await goOffline(sync);
    await sync.run(hurt(-3));
    await sync.run(hurt(-1));
    server.elsewhere(0);
    goOnline(sync);
    await isSaved(sync);
    expect(server.health()).toBe(6);
    expect(server.done).toBe(2);
    // The refused one has a key of its own.
    expect(new Set(server.keys).size).toBe(3);
  });

  it("goes on with the others when it is discarded", async () => {
    const sync = await editing();
    await goOffline(sync);
    await sync.run(hurt(-3));
    await sync.run(hurt(-1));
    server.elsewhere(-5);
    goOnline(sync);
    await until(() => sync.get().review !== undefined);
    await sync.discard(sync.get().review?.id ?? "");
    await isSaved(sync);
    expect(server.health()).toBe(4);
  });

  it("asks for a correction when the server does not take the value", async () => {
    const sync = await editing();
    await sync.run(hurt(0));
    await until(() => sync.get().sync === "correction");
    expect(sync.get().review?.refused).toEqual({ reason: "rejected", message: "Not zero." });
    await sync.discard(sync.get().review?.id ?? "");
    await until(() => sync.get().sync === "saved");
  });
});

describe("a sign-in that is over", () => {
  it("keeps what is there and goes on after a new one", async () => {
    const sync = await editing();
    server.signedIn = false;
    await sync.run(hurt(-2));
    await until(() => sync.get().sync === "signIn");
    expect(healthIn(sync.get().play)).toBe(8);
    server.signedIn = true;
    sync.wake();
    await isSaved(sync);
    expect(server.done).toBe(1);
  });
});

describe("a character that is no longer shared", () => {
  it("is hidden and removed from the device", async () => {
    const sync = await editing();
    server.visible = false;
    await sync.refresh();
    expect(sync.get()).toMatchObject({ sync: "gone", readOnly: "gone", play: undefined, waiting: [] });
    expect(await sync.run(hurt(-1))).toBe(false);
    expect(await (await openStore(ACCOUNT)).update("c1")).toBe(EMPTY);
  });

  it("disappears from every tab", async () => {
    const first = await editing();
    const second = tab();
    await until(() => healthIn(second.get().play) === 10);
    server.visible = false;
    await first.refresh();
    await until(() => second.get().sync === "gone");
  });

  it("does not come back with an answer that was under way", async () => {
    const sync = await editing();
    server.elsewhere(-5);
    let pass = () => {};
    server.gate = new Promise((resolve) => (pass = resolve));
    const reading = sync.refresh();
    await until(() => server.asked.length === 2);
    sync.stop();
    pass();
    await reading;
    const kept = await (await openStore(ACCOUNT)).update("c1");
    expect(healthIn(kept.play)).toBe(10);
  });
});

describe("two tabs", () => {
  it("only one edits, and the other shows the same", async () => {
    const first = await editing();
    const second = tab();
    await until(() => second.get().readOnly === "elsewhere");
    expect(await second.run(hurt(-1))).toBe(false);

    await goOffline(first);
    await first.run(hurt(-3));
    await until(() => healthIn(second.get().play) === 7);
    expect(second.get().sync).toBe("pending");

    // The other tab gets the lock, and sends what this one left.
    online = true;
    server.network = "up";
    first.stop();
    await isSaved(second);
    expect(second.get().readOnly).toBeUndefined();
    expect(server.health()).toBe(7);
  });

  it("cannot edit in a browser without locks", async () => {
    const sync = tab({ locks: undefined });
    await sync.refresh();
    await until(() => sync.get().readOnly === "unsupported");
    expect(await sync.run(hurt(-1))).toBe(false);
    expect(healthIn(sync.get().play)).toBe(10);
  });
});

describe("a browser that does not store", () => {
  it("shows the sheet while there is a network, and changes nothing", async () => {
    const sync = tab({ openStore: () => Promise.reject(new Error("private window")) });
    await sync.refresh();
    expect(sync.get()).toMatchObject({ sync: "onlineOnly", readOnly: "storage" });
    expect(healthIn(sync.get().play)).toBe(10);
    expect(await sync.run(hurt(-1))).toBe(false);
  });

  it("refuses a change that it could lose, lets another tab edit, and edits again when asked", async () => {
    const real = await openStore(ACCOUNT);
    let full = false;
    const store: AccountStore = {
      ...real,
      update: (id, change) =>
        full && change ? Promise.reject(new DOMException("", "QuotaExceededError")) : real.update(id, change),
    };
    const sync = await editing({ openStore: async () => store });
    full = true;
    expect(await sync.run(hurt(-1))).toBe(false);
    expect(sync.get()).toMatchObject({ sync: "storage", readOnly: "storage", waiting: [] });
    expect(healthIn(sync.get().play)).toBe(10);
    expect(server.done).toBe(0);
    // Reading works, and does not hide the failure.
    server.elsewhere(-2);
    await sync.refresh();
    expect(sync.get().sync).toBe("storage");
    expect(healthIn(sync.get().play)).toBe(8);

    const other = await editing();
    await sync.editAgain();
    expect(sync.get()).toMatchObject({ sync: "storage", readOnly: "storage" });
    full = false;
    await sync.editAgain();
    await until(() => sync.get().readOnly === "elsewhere");
    expect(sync.get().sync).toBe("saved");
    other.stop();
    await until(() => sync.get().readOnly === undefined);
    real.close();
  });

  it("ends a command that was under way as the server did", async () => {
    const real = await openStore(ACCOUNT);
    let full = false;
    const store: AccountStore = {
      ...real,
      update: (id, change) => (full && change ? Promise.reject(new Error("full")) : real.update(id, change)),
    };
    const sync = await editing({ openStore: async () => store });
    let pass = () => {};
    server.gate = new Promise((resolve) => (pass = resolve));
    await sync.run(hurt(-3));
    await until(() => sync.get().sync === "saving");
    full = true;
    pass();
    await until(() => sync.get().sync === "storage");
    expect(healthIn(sync.get().play)).toBe(7);
    // The device still has the command. The next one to edit sends it again.
    const other = await editing();
    await isSaved(other);
    expect(server.done).toBe(1);
    real.close();
  });
});

describe("a change event", () => {
  it("leads to one read, and none for what is known", async () => {
    const sync = await editing();
    const reads = () => server.asked.filter((route) => route.startsWith("GET")).length;
    const before = reads();
    sync.changed({ type: "character", id: "c1", revision: 1 });
    expect(reads()).toBe(before);
    server.elsewhere(-1);
    sync.changed({ type: "character", id: "c1", revision: 2 });
    sync.changed({ type: "image", id: "x", revision: 1 });
    sync.changed({ type: "decks", id: "x", revision: null });
    await until(() => healthIn(sync.get().play) === 9);
    await sync.refresh();
    expect(reads()).toBeLessThanOrEqual(before + 3);
  });

  it("of what others do at the table leads to none, and is passed on", async () => {
    const sync = await editing();
    const heard: string[] = [];
    const end = sync.onChange(({ type }) => heard.push(type));
    const reads = () => server.asked.filter((route) => route.startsWith("GET")).length;
    const before = reads();
    sync.changed({ type: "roll", id: "r1", revision: null, characterId: "someone else" });
    sync.changed({ type: "content", id: "n1", revision: 1 });
    expect([reads(), heard]).toEqual([before, ["roll", "content"]]);
    sync.changed({ type: "roll", id: "r2", revision: null, characterId: "c1" });
    expect(reads()).toBe(before + 1);
    end();
    sync.changed({ type: "content", id: "n2", revision: 1 });
    expect(heard).toHaveLength(3);
    await sync.refresh();
  });
});
