import "fake-indexeddb/auto";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { ApiError } from "../api/call.ts";
import { hurt } from "../testing/fake-server.ts";
import { withCommand } from "./record.ts";
import { type AccountStore, deleteStore, openStore } from "./store.ts";
import { storedRead } from "./stored-read.ts";

const opened: AccountStore[] = [];
const open = async (account = "ada") => {
  const store = await openStore(account);
  opened.push(store);
  return store;
};
const queue = (id: string) => (record: Parameters<typeof withCommand>[0]) =>
  withCommand(record, hurt(-1), { id, key: id, queuedAt: 0 });

afterEach(async () => {
  for (const store of opened.splice(0)) store.close();
  await deleteStore("ada");
  await deleteStore("bo");
});

it("keeps the changes of two tabs that write at the same time", async () => {
  const [one, two] = [await open(), await open()];
  await Promise.all([
    one.update("c1", queue("a")),
    two.update("c1", queue("b")),
    one.update("c1", queue("c")),
    two.update("c2", queue("d")),
  ]);
  const { queue: kept } = await one.update("c1");
  expect(kept.map(({ id }) => id).sort()).toEqual(["a", "b", "c"]);
  expect(await two.unsent()).toEqual(
    new Map([
      ["c1", 3],
      ["c2", 1],
    ]),
  );
});

it("writes nothing when nothing changed, and tells the other tabs of the rest", async () => {
  const [one, two] = [await open(), await open()];
  const heard = vi.fn();
  two.subscribe(heard);
  await one.update("c1", (record) => record);
  await one.update("c1");
  await one.update("c2", queue("a"));
  await one.remove("c2");
  await vi.waitFor(() => expect(heard.mock.calls).toEqual([["c2"], ["c2"]]));
});

it("deletes everything of an account, also while another tab has it open", async () => {
  const tab = await open();
  await tab.update("c1", queue("a"));
  const other = await open("bo");
  await other.update("c1", queue("b"));
  await deleteStore("ada");
  await expect(tab.update("c1")).rejects.toThrow();
  expect((await (await open()).unsent()).size).toBe(0);
  expect((await other.unsent()).size).toBe(1);
});

it("opens a list with what was kept, and asks the server", async () => {
  const store = await open();
  const queryKey = ["characters"];
  const fetching = async (read: () => Promise<unknown>, client = new QueryClient()) => {
    const seen: unknown[] = [];
    client.getQueryCache().subscribe(() => {
      const data = client.getQueryData(queryKey);
      if (data !== undefined && data !== seen.at(-1)) seen.push(data);
    });
    const queryFn = storedRead(async () => store, read);
    await client.fetchQuery({ queryKey, queryFn, retry: false }).catch(() => {});
    return { seen, client };
  };
  expect((await fetching(async () => "first")).seen).toEqual(["first"]);
  expect((await fetching(async () => "second")).seen).toEqual(["first", "second"]);

  const lost = await fetching(() => Promise.reject(new ApiError("unreachable", "", 0)));
  expect(lost.client.getQueryData(queryKey)).toBe("second");
  const refused = await fetching(() => Promise.reject(new ApiError("not_found", "", 404)));
  expect(refused.client.getQueryData(queryKey)).toBeUndefined();
  expect(await store.read(JSON.stringify(queryKey))).toBeUndefined();

  const without = storedRead(
    () => Promise.reject(new Error("private window")),
    async () => "online",
  );
  expect(await new QueryClient().fetchQuery({ queryKey, queryFn: without })).toBe("online");
});

it("keeps only what may stay, and asks nothing while what is kept will do", async () => {
  const store = await open();
  const queryKey = ["templates", "c1", 4];
  type Kept = { rules: number; names: string[] };
  const read = vi.fn(async (): Promise<Kept> => ({ rules: 1, names: ["Rope", "Secret"] }));
  const ask = (rules: number) =>
    new QueryClient().fetchQuery({
      queryKey: [...queryKey, rules],
      queryFn: storedRead<Kept>(async () => store, read, {
        enough: (kept) => kept.rules === rules,
        keep: ({ names, ...rest }) => ({ ...rest, names: names.filter((name) => name !== "Secret") }),
        keptAs: queryKey,
      }),
    });
  expect((await ask(1)).names).toEqual(["Rope", "Secret"]);
  expect((await ask(1)).names).toEqual(["Rope"]);
  expect(read).toHaveBeenCalledTimes(1);
  await ask(2);
  expect(read).toHaveBeenCalledTimes(2);

  // A character that is gone takes with it whatever else was kept about it.
  await store.write(JSON.stringify(["templates", "c2"]), { value: "another", readAt: 0 });
  await store.remove("c1");
  expect(await store.read(JSON.stringify(queryKey))).toBeUndefined();
  expect(await store.read(JSON.stringify(["templates", "c2"]))).toMatchObject({ value: "another" });
});
