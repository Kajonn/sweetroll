import type { CampaignSession, CharacterPlay } from "@sweetroll/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Call } from "../../api/call.ts";
import { healthIn, hurt, playOf } from "../../testing/fake-server.ts";
import { type Board, createBoard } from "./board.ts";

const CAMPAIGN = "g1";
const inCampaign = (characterId: string, revision = 1, health = 10): CharacterPlay => {
  const play = playOf(revision, health, characterId);
  const character = {
    ...play.character,
    characterId,
    lifecycle: "active",
    campaign: { campaignId: CAMPAIGN },
  };
  return { ...play, character, playable: true } as CharacterPlay;
};

/** The characters of a campaign on a server, which counts what it is asked. */
function table(...ids: string[]) {
  const characters = new Map(ids.map((id) => [id, inCampaign(id)]));
  const server = {
    characters,
    asked: [] as string[],
    up: true,
    pageSize: 100,
    set: (id: string, revision: number, health: number) =>
      characters.set(id, inCampaign(id, revision, health)),
    call: (async (
      route: string,
      {
        params,
        query,
        body,
      }: { params: Record<string, string>; query?: { cursor?: string }; body?: { delta: number } },
    ) => {
      server.asked.push(route.replace(/.*\//, ""));
      if (!server.up) throw new ApiError("unreachable", "No network", 0);
      if (route.endsWith("/session")) {
        const from = Number(query?.cursor ?? 0);
        const to = from + server.pageSize;
        const all = [...characters.values()];
        const nextCursor = to < all.length ? String(to) : null;
        return { characters: all.slice(from, to), decks: [{ deckId: "omens", left: 3 }], nextCursor };
      }
      if (route.endsWith("/decks")) return { decks: [{ deckId: "omens", left: 2 }] };
      const { characterId = "" } = params;
      const play = characters.get(characterId);
      if (play === undefined) throw new ApiError("not_found", "Not found.", 404);
      if (body === undefined) return play;
      const revision = play.character.revision + 1;
      server.set(characterId, revision, (healthIn(play) ?? 0) + body.delta);
      return { characterId, revision };
    }) as unknown as Call,
  };
  return server;
}

let server: ReturnType<typeof table>;
let board: Board;
const start = () => {
  board = createBoard({
    campaignId: CAMPAIGN,
    call: server.call,
    complete: (character: CampaignSession["characters"][number]) => character as CharacterPlay,
  });
  board.onBehind();
};
const shown = () => board.get().rows?.map(({ characterId, play }) => [characterId, healthIn(play)]);
const until = (check: () => unknown, expected: unknown) =>
  vi.waitFor(() => expect(check()).toEqual(expected), { interval: 2 });
const changed = (id: string, revision: number) =>
  board.onChange({ type: "character", id, revision } as never);

beforeEach(() => {
  server = table("rowan", "ash", "hound");
});
afterEach(() => board.stop());

describe("the characters of a session", () => {
  it("come with one read, in the order of the server", async () => {
    start();
    await until(shown, [
      ["rowan", 10],
      ["ash", 10],
      ["hound", 10],
    ]);
    expect(server.asked).toEqual(["session"]);
    expect(board.get().cut).toBe(false);
  });

  it("come in parts when there are many, and are shown together", async () => {
    server.pageSize = 2;
    const seen: (number | undefined)[] = [];
    start();
    board.subscribe(() => seen.push(board.get().rows?.length));
    await until(shown, expect.arrayContaining([["hound", 10]]));
    expect(server.asked).toEqual(["session", "session"]);
    expect(seen.filter((count) => count !== undefined && count !== 3)).toEqual([]);
  });

  it("are read one by one when one changes", async () => {
    start();
    await until(() => shown()?.length, 3);
    server.asked.length = 0;
    server.set("ash", 2, 4);
    changed("ash", 2);
    await until(() => shown()?.[1], ["ash", 4]);
    expect(server.asked).toEqual(["play"]);
  });

  it("are not read again for one's own change", async () => {
    start();
    await until(() => shown()?.length, 3);
    const answers = vi.fn();
    board.onAnswer((row, command) => answers(row.characterId, command.kind));
    board.get().rows?.[2]?.sync.run(hurt(-3));
    await until(() => shown()?.[2], ["hound", 7]);
    await until(() => answers.mock.calls, [["hound", "adjustResource"]]);
    await until(() => board.get().rows?.[2]?.state.waiting.length, 0);
    server.asked.length = 0;
    changed("hound", 2);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(server.asked).toEqual([]);
  });

  it("are all read when a new one appears", async () => {
    start();
    await until(() => shown()?.length, 3);
    server.set("hedda", 1, 6);
    changed("hedda", 1);
    await until(() => shown()?.[3], ["hedda", 6]);
  });

  it("leave when they are archived, brought elsewhere or hidden", async () => {
    start();
    await until(() => shown()?.length, 3);
    const rowan = server.characters.get("rowan") as CharacterPlay;
    server.characters.set("rowan", {
      ...rowan,
      character: { ...rowan.character, revision: 2, campaign: null },
    });
    server.characters.delete("ash");
    changed("rowan", 2);
    changed("ash", 2);
    await until(shown, [["hound", 10]]);
  });

  it("share their decks, which are read alone", async () => {
    start();
    await until(() => board.get().decks, [{ deckId: "omens", left: 3 }]);
    server.asked.length = 0;
    board.onChange({ type: "decks", id: CAMPAIGN } as never);
    await until(() => board.get().decks, [{ deckId: "omens", left: 2 }]);
    expect(server.asked).toEqual(["decks"]);
  });

  it("stay while the server is away, which is said, and are read again after", async () => {
    start();
    await until(() => shown()?.length, 3);
    server.up = false;
    board.onBehind();
    await until(() => board.get().problem?.code, "unreachable");
    expect(shown()).toHaveLength(3);
    server.up = true;
    server.set("ash", 5, 1);
    board.onBehind();
    await until(() => shown()?.[1], ["ash", 1]);
    expect(board.get().problem).toBeUndefined();
  });

  it("are read once more when the server came back during a read that fails", async () => {
    start();
    await until(() => shown()?.length, 3);
    server.up = false;
    board.onBehind();
    server.up = true;
    server.set("ash", 5, 1);
    board.onBehind();
    await until(() => shown()?.[1], ["ash", 1]);
    expect(board.get().problem).toBeUndefined();
  });

  it("still get a change that was made just before the board closed", async () => {
    start();
    await until(() => shown()?.length, 3);
    board.get().rows?.[0]?.sync.run(hurt(-1));
    board.stop();
    await until(() => healthIn(server.characters.get("rowan")), 9);
  });
});
