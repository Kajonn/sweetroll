import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../testing/database.ts";
import { type ChangeHub, startChangeHub } from "./change-hub.ts";
import { type Announcement, announce, type Topic } from "./changes.ts";

const change = (topic: Topic, id: string): Announcement => ({ topic, type: "content", id, to: "everyone" });

describe.skipIf(!hasTestDatabase)("the change hub", () => {
  let db: TestDatabase;
  let hub: ChangeHub;
  const failures: unknown[] = [];

  beforeAll(async () => {
    db = await createTestDatabase();
    hub = await startChangeHub({
      databaseUrl: db.url,
      reportError: (error) => failures.push(error),
      retryMs: 100,
      probeMs: 50,
    });
  });

  afterAll(async () => {
    await hub?.close();
    await db?.drop();
  });

  async function tell(...announcements: Announcement[]): Promise<void> {
    const client = await db.pool.connect();
    try {
      await announce(client, announcements);
    } finally {
      client.release();
    }
  }

  /** Someone who listens, and what they heard. */
  function listener(...topics: Topic[]) {
    const heard: string[] = [];
    const lost = vi.fn();
    const stop = hub.listen(topics, { hear: ({ id }) => heard.push(id), lost });
    return { heard, lost, stop };
  }

  it("passes what is announced to who listens there, in order", async () => {
    const both = listener("campaign:a", "character:a");
    const other = listener("campaign:b");

    await tell(change("campaign:a", "1"), change("character:a", "2"), change("campaign:a", "3"));
    await tell(change("campaign:b", "4"));

    await vi.waitFor(() => expect(other.heard).toEqual(["4"]));
    expect(both.heard).toEqual(["1", "2", "3"]);
  });

  it("passes nothing to who stopped listening", async () => {
    const gone = listener("campaign:c");
    const stays = listener("campaign:c");
    gone.stop?.();

    await tell(change("campaign:c", "1"));

    await vi.waitFor(() => expect(stays.heard).toEqual(["1"]));
    expect(gone.heard).toEqual([]);
  });

  it("tells everyone when the connection breaks, takes nobody meanwhile and connects again", async () => {
    const before = listener("campaign:d", "character:d");

    await db.pool.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
       WHERE application_name = 'sweetroll changes' AND datname = current_database()`,
    );

    await vi.waitFor(() => expect(before.lost).toHaveBeenCalledTimes(1));
    expect(hub.listen(["campaign:d"], { hear: vi.fn(), lost: vi.fn() })).toBeUndefined();
    expect(failures).toHaveLength(1);

    const after = await vi.waitFor(() => {
      const joined = listener("campaign:d");
      expect(joined.stop).toBeDefined();
      return joined;
    });
    await tell(change("campaign:d", "1"));
    await vi.waitFor(() => expect(after.heard).toEqual(["1"]));
    expect(before.heard).toEqual([]);
  });
});
