import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/call.ts";
import { Draft } from "./draft.ts";

type Document = { name: string; level: number };
const first: Document = { name: "Trail", level: 1 };
const named = (name: string) => (document: Document) => ({ ...document, name });

/** A server that keeps one draft. `refuse` is what it says to the next saves instead. */
function setUp() {
  const refuse: ApiError[] = [];
  const server = { revision: 1, document: first };
  const save = vi.fn(
    async (document: Document, meta: { expectedRevision: number; idempotencyKey: string }) => {
      const refusal = refuse.shift();
      if (refusal) throw refusal;
      if (meta.expectedRevision !== server.revision)
        throw new ApiError("conflict", "Changed.", 409, { details: { latestRevision: server.revision } });
      server.revision += 1;
      server.document = document;
      return { revision: server.revision };
    },
  );
  return { refuse, server, save, draft: new Draft({ revision: 1, document: first }, save) };
}
const passed = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const lost = () => new ApiError("unreachable", "", 0);

describe("a draft", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("is saved once when someone pauses, and says so", async () => {
    const { draft, save, server } = setUp();
    const seen: string[] = [];
    draft.subscribe(() => seen.push(draft.get().status));
    draft.edit(named("W"), "name");
    draft.edit(named("Wi"), "name");
    await passed(700);
    expect(save).toHaveBeenCalledTimes(1);
    expect(server.document.name).toBe("Wi");
    expect(draft.get()).toMatchObject({ status: "saved", revision: 2 });
    expect(seen).toEqual(["saving", "saving", "saved"]);
  });

  it("saves what was typed while an earlier save was on its way", async () => {
    const { draft, save, server } = setUp();
    let answer: () => void = () => {};
    save.mockImplementationOnce(async (document) => {
      await new Promise<void>((resolve) => {
        answer = resolve;
      });
      server.revision += 1;
      server.document = document;
      return { revision: server.revision };
    });
    draft.edit(named("One"));
    await passed(600);
    draft.edit(named("Two"));
    await passed(5000);
    expect(save).toHaveBeenCalledTimes(1);
    answer();
    await passed(600);
    expect(server).toMatchObject({ revision: 3, document: { name: "Two" } });
    expect(draft.get()).toMatchObject({ status: "saved", revision: 3 });
  });

  it("undoes a word at a time, and every other edit on its own", async () => {
    const { draft } = setUp();
    draft.edit(named("W"), "name");
    draft.edit(named("Wi"), "name");
    await passed(2000);
    draft.edit(named("Win"), "name");
    draft.edit((document) => ({ ...document, level: 2 }));
    expect(draft.get()).toMatchObject({ undo: true, redo: false });
    const names = [];
    while (draft.get().undo) {
      draft.undo();
      names.push(`${draft.get().document.name} ${draft.get().document.level}`);
    }
    expect(names).toEqual(["Win 1", "Wi 1", "Trail 1"]);
    draft.redo();
    expect(draft.get()).toMatchObject({ document: { name: "Wi" }, redo: true });
    draft.edit(named("Other"));
    expect(draft.get().redo).toBe(false);
  });

  it("does nothing when an edit changes nothing, or undo leads back to what is saved", async () => {
    const { draft, save } = setUp();
    draft.edit((document) => document);
    draft.edit(named("W"));
    draft.undo();
    expect(draft.get().status).toBe("saved");
    await passed(1000);
    expect(save).not.toHaveBeenCalled();
  });

  it("asks the same again after a lost answer, and then for what is new", async () => {
    const { draft, save, refuse } = setUp();
    refuse.push(lost(), lost());
    draft.edit(named("One"));
    await passed(600);
    expect(draft.get().status).toBe("pending");
    draft.edit(named("Two"));
    expect(draft.get().status).toBe("pending");
    await passed(20_000);
    expect(draft.get()).toMatchObject({ status: "saved", revision: 3, document: { name: "Two" } });
    const keys = save.mock.calls.map(([document, { idempotencyKey }]) => [document.name, idempotencyKey]);
    expect(keys.map(([name]) => name)).toEqual(["One", "One", "One", "Two"]);
    expect(new Set(keys.map(([, key]) => key)).size).toBe(2);
  });

  it("asks what to do when the draft was changed elsewhere", async () => {
    for (const choice of ["mine", "theirs"] as const) {
      const { draft, server } = setUp();
      Object.assign(server, { revision: 5, document: { name: "Theirs", level: 9 } });
      draft.edit(named("Mine"));
      await passed(600);
      expect(draft.get().status).toBe("review");
      draft.edit((document) => ({ ...document, level: 3 }));
      await passed(5000);
      expect(server.revision).toBe(5);
      if (choice === "mine") {
        draft.keepMine();
        await passed(10);
        expect(server).toMatchObject({ revision: 6, document: { name: "Mine", level: 3 } });
      } else {
        draft.takeTheirs(server);
        expect(draft.get()).toMatchObject({ status: "saved", revision: 5, document: { name: "Theirs" } });
        draft.undo();
        await passed(600);
        expect(server).toMatchObject({ revision: 6, document: { name: "Mine", level: 3 } });
      }
      expect(draft.get().status).toBe("saved");
    }
  });

  it("says why the server does not take it, until the next edit", async () => {
    const { draft, refuse } = setUp();
    refuse.push(new ApiError("unprocessable", "Too many attributes.", 422));
    draft.edit(named("One"));
    await passed(600);
    expect(draft.get()).toMatchObject({
      status: "correction",
      refusal: { message: "Too many attributes." },
    });
    draft.edit(named("Two"));
    expect(draft.get().refusal).toBeUndefined();
    await passed(600);
    expect(draft.get().status).toBe("saved");
  });

  it("goes on after signing in again", async () => {
    const { draft, refuse } = setUp();
    refuse.push(new ApiError("unauthenticated", "", 401));
    draft.edit(named("One"));
    await passed(600);
    expect(draft.get().status).toBe("signIn");
    draft.retry();
    await passed(10);
    expect(draft.get().status).toBe("saved");
  });

  it("saves at once when asked, and says whether it could", async () => {
    const { draft, refuse, server } = setUp();
    expect(await draft.flush()).toBe(true);
    draft.edit(named("One"));
    expect(await draft.flush()).toBe(true);
    expect(server.document.name).toBe("One");
    refuse.push(lost());
    draft.edit(named("Two"));
    expect(await draft.flush()).toBe(false);
  });

  it("takes over what another command changed on the server", async () => {
    const { draft, server } = setUp();
    draft.edit(named("One"));
    await draft.flush();
    draft.edit(named("Two"));
    // Such as a picture, which the server put into its draft itself.
    const change = (document: Document) => ({ ...document, level: 7 });
    server.document = change(server.document);
    server.revision += 1;
    draft.changedOnServer(change, server.revision);
    await passed(600);
    expect(server.document).toEqual({ name: "Two", level: 7 });
    draft.undo();
    expect(draft.get().document).toEqual({ name: "One", level: 7 });
  });
});
