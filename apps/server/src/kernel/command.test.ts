import { randomUUID } from "node:crypto";
import pg from "pg";
import { insertCampaign } from "../testing/campaigns.ts";
import { createTestDatabase, hasTestDatabase, insertUser, type TestDatabase } from "../testing/database.ts";
import { compiledPackage, insertSystem, insertVersion } from "../testing/systems.ts";
import { type Announcement, CHANGE_CHANNEL } from "./changes.ts";
import { type Feature, findReplay, type Kernel, runCommand } from "./command.ts";
import { type Principal, sessionPrincipal, tokenPrincipal } from "./principal.ts";
import { pruneReceipts, RECEIPT_TTL_MS } from "./receipts.ts";

type Note = { id: string; ownerId: string; body: string; revision: number };
type Rename = { noteId: string; body: string };
type Renamed = { noteId: string; body: string; revision: number };

const NOW = new Date("2026-12-15T12:00:00Z");

const changed = ({ id, revision }: Pick<Note, "id" | "revision">): Announcement => ({
  topic: `character:${id}`,
  type: "character",
  id,
  revision,
  to: "everyone",
});

function renameNote(options: { activityKind?: string } = {}): Feature<Rename, Note, Note, Renamed> {
  return {
    kind: "test.note.rename",
    scope: "characters:write",
    async load(tx, command) {
      const { rows } = await tx.query<{ id: string; owner_id: string; body: string; revision: number }>(
        "SELECT * FROM test_notes WHERE id = $1 FOR UPDATE",
        [command.noteId],
      );
      const row = rows[0];
      return row && { id: row.id, ownerId: row.owner_id, body: row.body, revision: row.revision };
    },
    canAccess: (principal, note) => note.ownerId === principal.userId,
    revision: (note) => note.revision,
    decide(note, command) {
      if (command.body.length === 0) return { ok: false, code: "unprocessable", message: "Write something." };
      const next = { ...note, body: command.body, revision: note.revision + 1 };
      return {
        ok: true,
        change: next,
        result: { noteId: note.id, body: next.body, revision: next.revision },
        audit: [{ scopeType: "note", scopeId: note.id, kind: "note.renamed", details: { from: note.body } }],
        activity: [
          {
            kind: options.activityKind ?? "note.renamed",
            campaignId: note.id,
            payload: { body: next.body },
          },
        ],
        announce: [changed(next), changed(next)],
      };
    },
    async save(tx, _note, next) {
      await tx.query("UPDATE test_notes SET body = $2, revision = $3 WHERE id = $1", [
        next.id,
        next.body,
        next.revision,
      ]);
    },
  };
}

describe.skipIf(!hasTestDatabase)("runCommand", () => {
  let db: TestDatabase;
  let kernel: Kernel & { pool: pg.Pool };
  let versionId: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    await db.pool.query(
      `CREATE TABLE test_notes (
         id uuid PRIMARY KEY, owner_id uuid NOT NULL, body text NOT NULL, revision integer NOT NULL
       )`,
    );
    kernel = { pool: db.pool, now: () => NOW };
    const systemId = await insertSystem(db.pool, { ownerId: await insertUser(db.pool) });
    versionId = await insertVersion(db.pool, systemId, compiledPackage(systemId));
  });

  afterAll(async () => {
    await db?.drop();
  });

  async function signedIn(): Promise<Principal> {
    return sessionPrincipal(await insertUser(db.pool));
  }

  async function newNote(owner: Principal, body = "first"): Promise<string> {
    const id = randomUUID();
    await db.pool.query("INSERT INTO test_notes VALUES ($1, $2, $3, 1)", [id, owner.userId, body]);
    // The note's activity needs something real to belong to.
    await insertCampaign(db.pool, { campaignId: id, ownerId: owner.userId, versionId });
    return id;
  }

  async function countRows(table: string, column: string, value: string): Promise<number> {
    const { rows } = await db.pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM ${table} WHERE ${column} = $1`,
      [value],
    );
    return Number(rows[0]?.n);
  }

  async function note(id: string): Promise<{ body: string; revision: number }> {
    const { rows } = await db.pool.query<{ body: string; revision: number }>(
      "SELECT body, revision FROM test_notes WHERE id = $1",
      [id],
    );
    return rows[0]!;
  }

  async function waitingLocks(): Promise<number> {
    const { rows } = await db.pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
       WHERE NOT l.granted AND a.datname = current_database()`,
    );
    return Number(rows[0]?.n);
  }

  function meta(key: string = randomUUID(), expectedRevision?: number) {
    return { idempotencyKey: key, requestId: "req-test", ...(expectedRevision ? { expectedRevision } : {}) };
  }

  it("saves the change with its audit, activity and receipt", async () => {
    const owner = await signedIn();
    const id = await newNote(owner);
    const key = randomUUID();

    const outcome = await runCommand(
      kernel,
      renameNote(),
      owner,
      { noteId: id, body: "second" },
      meta(key, 1),
    );

    expect(outcome).toEqual({
      ok: true,
      replayed: false,
      result: { noteId: id, body: "second", revision: 2 },
    });
    expect(await note(id)).toEqual({ body: "second", revision: 2 });
    const audit = await db.pool.query(
      "SELECT user_id, via, kind, details, request_id FROM audit_log WHERE scope_id = $1",
      [id],
    );
    expect(audit.rows).toEqual([
      {
        user_id: owner.userId,
        via: "session",
        kind: "note.renamed",
        details: { from: "first" },
        request_id: "req-test",
      },
    ]);
    const activity = await db.pool.query(
      "SELECT actor_id, kind, payload FROM activity WHERE campaign_id = $1",
      [id],
    );
    expect(activity.rows).toEqual([
      {
        actor_id: owner.userId,
        kind: "note.renamed",
        payload: { body: "second" },
      },
    ]);
    const receipt = await db.pool.query<{ command_kind: string; expires_at: Date }>(
      "SELECT command_kind, expires_at FROM command_receipts WHERE user_id = $1 AND idempotency_key = $2",
      [owner.userId, key],
    );
    expect(receipt.rows).toEqual([
      { command_kind: "test.note.rename", expires_at: new Date(NOW.getTime() + RECEIPT_TTL_MS) },
    ]);
  });

  it("replays the stored result for the same key and input without running again", async () => {
    const owner = await signedIn();
    const id = await newNote(owner);
    const key = randomUUID();
    const command = { noteId: id, body: "second" };

    const first = await runCommand(kernel, renameNote(), owner, command, meta(key, 1));
    const retry = await runCommand(kernel, renameNote(), owner, command, meta(key, 1));

    expect(retry).toEqual({ ok: true, replayed: true, result: first.ok && first.result });
    expect(await note(id)).toEqual({ body: "second", revision: 2 });
    expect(await countRows("audit_log", "scope_id", id)).toBe(1);
    expect(await countRows("activity", "campaign_id", id)).toBe(1);
  });

  it("refuses a reused key with different input", async () => {
    const owner = await signedIn();
    const id = await newNote(owner);
    const key = randomUUID();
    await runCommand(kernel, renameNote(), owner, { noteId: id, body: "second" }, meta(key));

    const reuse = await runCommand(kernel, renameNote(), owner, { noteId: id, body: "third" }, meta(key));
    const otherRevision = await runCommand(
      kernel,
      renameNote(),
      owner,
      { noteId: id, body: "second" },
      meta(key, 2),
    );

    expect(reuse).toMatchObject({ ok: false, code: "idempotency_mismatch" });
    expect(otherRevision).toMatchObject({ ok: false, code: "idempotency_mismatch" });
    expect(await note(id)).toEqual({ body: "second", revision: 2 });
  });

  it("keeps idempotency keys separate per user", async () => {
    const first = await signedIn();
    const second = await signedIn();
    const key = randomUUID();
    const a = await newNote(first);
    const b = await newNote(second);

    await runCommand(kernel, renameNote(), first, { noteId: a, body: "mine" }, meta(key));
    const other = await runCommand(kernel, renameNote(), second, { noteId: b, body: "theirs" }, meta(key));

    expect(other).toMatchObject({ ok: true, replayed: false });
  });

  it("reports a revision conflict with the current revision", async () => {
    const owner = await signedIn();
    const id = await newNote(owner);
    await runCommand(kernel, renameNote(), owner, { noteId: id, body: "second" }, meta(undefined, 1));

    const stale = await runCommand(
      kernel,
      renameNote(),
      owner,
      { noteId: id, body: "late" },
      meta(undefined, 1),
    );

    expect(stale).toEqual({
      ok: false,
      code: "conflict",
      message: expect.any(String),
      details: { latestRevision: 2 },
    });
    expect(await note(id)).toEqual({ body: "second", revision: 2 });
  });

  it("answers not_found for a missing aggregate and for one the caller cannot access", async () => {
    const owner = await signedIn();
    const stranger = await signedIn();
    const id = await newNote(owner);

    const missing = await runCommand(
      kernel,
      renameNote(),
      owner,
      { noteId: randomUUID(), body: "x" },
      meta(),
    );
    const hidden = await runCommand(
      kernel,
      renameNote(),
      stranger,
      { noteId: id, body: "x" },
      meta(undefined, 1),
    );

    expect(missing).toMatchObject({ ok: false, code: "not_found" });
    expect(hidden).toEqual(missing);
    expect(await note(id)).toEqual({ body: "first", revision: 1 });
  });

  it("refuses a token without the feature's scope before touching the database", async () => {
    const reader = tokenPrincipal(randomUUID(), ["characters:read"]);
    const noDatabase: Kernel = {
      pool: {
        connect: () => {
          throw new Error("must not connect");
        },
      },
    };

    const outcome = await runCommand(
      noDatabase,
      renameNote(),
      reader,
      { noteId: randomUUID(), body: "x" },
      meta(),
    );

    expect(outcome).toMatchObject({
      ok: false,
      code: "insufficient_scope",
      details: { scope: "characters:write" },
    });
  });

  it("rejects malformed idempotency keys and revisions for features without one", async () => {
    const owner = await signedIn();
    const id = await newNote(owner);
    const noRevision = { ...renameNote() };
    delete noRevision.revision;

    const blank = await runCommand(kernel, renameNote(), owner, { noteId: id, body: "x" }, meta(""));
    const whitespace = await runCommand(kernel, renameNote(), owner, { noteId: id, body: "x" }, meta(" \n"));
    const unexpected = await runCommand(
      kernel,
      noRevision,
      owner,
      { noteId: id, body: "x" },
      meta(undefined, 1),
    );

    expect(blank).toMatchObject({ ok: false, code: "bad_request" });
    expect(whitespace).toMatchObject({ ok: false, code: "bad_request" });
    expect(unexpected).toMatchObject({ ok: false, code: "bad_request" });
  });

  it("stores nothing for a rejected command, so the same key can run again later", async () => {
    const owner = await signedIn();
    const id = await newNote(owner);
    const key = randomUUID();

    const rejected = await runCommand(kernel, renameNote(), owner, { noteId: id, body: "" }, meta(key));

    expect(rejected).toMatchObject({ ok: false, code: "unprocessable" });
    expect(await countRows("command_receipts", "idempotency_key", key)).toBe(0);
    expect(await countRows("audit_log", "scope_id", id)).toBe(0);
  });

  it("rolls back the change, audit and receipt when a later step fails", async () => {
    const owner = await signedIn();
    const id = await newNote(owner);
    const key = randomUUID();
    const broken = renameNote({ activityKind: "Not A Valid Kind" });

    await expect(
      runCommand(kernel, broken, owner, { noteId: id, body: "second" }, meta(key)),
    ).rejects.toThrow(/activity_kind_check/);

    expect(await note(id)).toEqual({ body: "first", revision: 1 });
    expect(await countRows("audit_log", "scope_id", id)).toBe(0);
    expect(await countRows("activity", "campaign_id", id)).toBe(0);
    expect(await countRows("command_receipts", "idempotency_key", key)).toBe(0);
  });

  it("rolls back and reports a rejection that only saving could find", async () => {
    const owner = await signedIn();
    const id = await newNote(owner);
    const full: Feature<Rename, Note, Note, Renamed> = {
      ...renameNote(),
      async save(tx, current, next) {
        await renameNote().save(tx, current, next);
        return { ok: false, code: "conflict", message: "Storage is full.", details: { limit: 1 } };
      },
    };

    const outcome = await runCommand(kernel, full, owner, { noteId: id, body: "second" }, meta());

    expect(outcome).toEqual({
      ok: false,
      code: "conflict",
      message: "Storage is full.",
      details: { limit: 1 },
    });
    expect(await note(id)).toEqual({ body: "first", revision: 1 });
    expect(await countRows("audit_log", "scope_id", id)).toBe(0);
  });

  it("needs a key, unless the feature says that one is optional", async () => {
    const owner = await signedIn();
    const id = await newNote(owner);
    const command = { noteId: id, body: "second" };
    const optional = { ...renameNote(), idempotency: "optional" as const };
    const withoutKey = { requestId: "req-test", expectedRevision: 1 };

    const refused = await runCommand(kernel, renameNote(), owner, command, withoutKey);
    expect(refused).toMatchObject({ ok: false, code: "bad_request" });

    const saved = await runCommand(kernel, optional, owner, command, withoutKey);
    expect(saved).toMatchObject({ ok: true, replayed: false });
    expect(await countRows("command_receipts", "user_id", owner.userId)).toBe(0);
    expect(await countRows("audit_log", "scope_id", id)).toBe(1);
    // A blind retry is stopped by the revision it names.
    const again = await runCommand(kernel, optional, owner, command, withoutKey);
    expect(again).toMatchObject({ ok: false, code: "conflict", details: { latestRevision: 2 } });

    const keyed = await runCommand(kernel, optional, owner, command, meta("save 1", 2));
    const replayed = await runCommand(kernel, optional, owner, command, meta("save 1", 2));
    expect([keyed, replayed]).toMatchObject([{ replayed: false }, { replayed: true }]);
  });

  it("finds the stored answer of a command before its costly preparation", async () => {
    const owner = await signedIn();
    const id = await newNote(owner);
    // The body stands for something prepared from the note, which may change between attempts.
    const prepared = { ...renameNote(), receiptInput: ({ noteId }: Rename) => ({ noteId }) };
    const attempt = meta("prepare", 1);
    const first = { noteId: id, body: "second" };

    expect(await findReplay(kernel, prepared, owner, { noteId: id }, attempt)).toBeUndefined();
    const done = await runCommand(kernel, prepared, owner, first, attempt);
    expect(await findReplay(kernel, prepared, owner, { noteId: id }, attempt)).toEqual({
      ...done,
      replayed: true,
    });
    const later = { noteId: id, body: "prepared again" };
    expect(await runCommand(kernel, prepared, owner, later, attempt)).toEqual({ ...done, replayed: true });
    expect(await findReplay(kernel, prepared, owner, { noteId: randomUUID() }, attempt)).toMatchObject({
      ok: false,
      code: "idempotency_mismatch",
    });
  });

  it("runs a concurrent retry with the same key once and replays it for the other caller", async () => {
    const owner = await signedIn();
    const id = await newNote(owner);
    const key = randomUUID();
    const command = { noteId: id, body: "second" };
    const base = renameNote();
    let loads = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The first call holds its transaction open after loading until the
    // second call is seen waiting on a lock.
    const held: typeof base = {
      ...base,
      async load(tx, input, principal) {
        const loaded = await base.load(tx, input, principal);
        loads += 1;
        if (loads === 1) await gate;
        return loaded;
      },
    };

    const first = runCommand(kernel, held, owner, command, meta(key));
    await vi.waitFor(() => expect(loads).toBe(1));
    const second = runCommand(kernel, held, owner, command, meta(key));
    await vi.waitFor(async () => expect(await waitingLocks()).toBe(1));
    release();
    const outcomes = await Promise.all([first, second]);

    expect(outcomes.map((outcome) => outcome.ok && outcome.replayed)).toEqual([false, true]);
    expect(loads).toBe(1);
    expect(await note(id)).toEqual({ body: "second", revision: 2 });
    expect(await countRows("audit_log", "scope_id", id)).toBe(1);
  });

  describe("change notifications", () => {
    let listener: pg.Client;
    let heard: string[];

    beforeAll(async () => {
      listener = new pg.Client({ connectionString: db.url });
      await listener.connect();
      listener.on("notification", (message) => {
        if (message.channel === CHANGE_CHANNEL && message.payload) heard.push(message.payload);
      });
      await listener.query(`LISTEN ${CHANGE_CHANNEL}`);
    });

    afterAll(async () => {
      await listener?.end();
    });

    beforeEach(() => {
      heard = [];
    });

    async function settle(): Promise<void> {
      // A round trip on the listening connection drains notifications already sent.
      await listener.query("SELECT 1");
    }

    it("announces each change once, after the change is visible to other connections", async () => {
      const owner = await signedIn();
      const id = await newNote(owner);
      let seenRevision: number | undefined;
      listener.once("notification", () => {
        void note(id).then((row) => {
          seenRevision = row.revision;
        });
      });

      await runCommand(kernel, renameNote(), owner, { noteId: id, body: "second" }, meta());
      await settle();
      await vi.waitFor(() => expect(seenRevision).toBeDefined());

      expect(heard.map((message) => JSON.parse(message))).toEqual([changed({ id, revision: 2 })]);
      expect(seenRevision).toBe(2);
    });

    it("sends nothing when the command rolls back, is rejected or is replayed", async () => {
      const owner = await signedIn();
      const id = await newNote(owner);
      const key = randomUUID();
      await runCommand(kernel, renameNote(), owner, { noteId: id, body: "second" }, meta(key));
      await settle();
      heard = [];

      await expect(
        runCommand(kernel, renameNote({ activityKind: "BAD" }), owner, { noteId: id, body: "x" }, meta()),
      ).rejects.toThrow();
      await runCommand(kernel, renameNote(), owner, { noteId: id, body: "" }, meta());
      await runCommand(kernel, renameNote(), owner, { noteId: id, body: "second" }, meta(key));
      await settle();

      expect(heard).toEqual([]);
    });
  });

  it("prunes receipts that expired before the cutoff", async () => {
    const owner = await signedIn();
    const id = await newNote(owner);
    const key = randomUUID();
    await runCommand(kernel, renameNote(), owner, { noteId: id, body: "second" }, meta(key));

    expect(await pruneReceipts(db.pool, NOW)).toBe(0);
    const removed = await pruneReceipts(db.pool, new Date(NOW.getTime() + RECEIPT_TTL_MS + 1));

    expect(removed).toBeGreaterThanOrEqual(1);
    expect(await countRows("command_receipts", "idempotency_key", key)).toBe(0);
  });
});
