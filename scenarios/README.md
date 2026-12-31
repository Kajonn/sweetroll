# Sweetroll API scenarios

A scenario is a session of play over the API, written so that it can be read. It
calls `/api/v1` as any client does, against a running server and PostgreSQL.

## Run them

With PostgreSQL as the [README](../README.md) starts it:

```sh
export TEST_DATABASE_URL=postgres://sweetroll:sweetroll@localhost:5432/sweetroll
npm run test:scenarios                         # all of them
npm run test:scenarios -- -t Knave             # one, by its title
SWEETROLL_SCENARIO_TRACE=1 npm run test:scenarios -- -t Knave
```

The run starts a server of its own on a new database, and removes both. Set
`SWEETROLL_SCENARIO_BASE_URL` to use a server that is running already; it needs
the development sign-in, and `TRUSTED_PROXY_CIDRS=127.0.0.1`, because every
scenario names an address of its own and without that all share the limits of one.

People sign in with names of their own (`code-ada-<8 hex digits>`), so scenarios
do not meet, and can run at once.

## Add a scenario

Add `scenarios/<name>.test.ts`. Copy the example below, give the scenario a title of its own, and run `npm run test:scenarios -- -t '<title>'`. When it never reads `versionId`, pass `{ usesFixture: false }` as the third argument, and no system is published for it.

```ts
import { expect } from "vitest";
import { scenario } from "./runner.ts";

scenario("the GM opens a campaign", async ({ actor, phase, versionId }) => {
  const gm = await actor("ada", ["campaigns:read", "campaigns:write"]);
  await phase("Create campaign");
  const { campaignId } = await gm.command<{ campaignId: string }>("POST /campaigns", {
    title: "Night Road", systemVersionId: versionId,
  }, 201);
  expect(await gm.json(`GET /campaigns/${campaignId}`)).toMatchObject({ title: "Night Road" });
});
```

Use the existing examples for larger flows.

| To write a scenario that exercises | Start here |
| --- | --- |
| Concurrent campaigns, access denial, or duplicate-command retries | [Two campaigns](campaign-isolation.test.ts) |
| Authoring rules, creating and equipping characters, or inviting players | [Knave setup](knave.test.ts#L39) |
| Rolls, item proposals, token moves, fog, or activity visibility | [Knave play session](knave.test.ts#L193) |
| Card decks, concurrent commands on shared campaign state, or a per-character deck | [Ember Road](card-decks.test.ts) |
| Named dice groups, saved-roll pushes after a sheet edit, or private push visibility | [Dice pool expedition](dice-pool.test.ts) |
| Scenes, pairing a display, event streams, or reading the pixels of a picture | [Scenes and displays](scenes-and-displays.test.ts) |
| Simulated dice, or requests with a browser session | [Physical dice](physical-dice.test.ts) |
| Shared weapon formulas, rules tables, presets, start-full resources, rest batches, applying a roll, targets of either kind, one class-like entry per path | [Ember Trail](ember-trail.test.ts) |

For an operation that you have not used, look up its path and method in
[`openapi.json`](../packages/contracts/openapi.json): `x-required-scopes`, the body and
the answers. The runner adds `/api/v1` to paths. [API and server](../spec/api.md)
explains revisions, idempotency keys and errors.

## Runner helpers

- Use `actor` with `ada`, `bob`, `cara`, `dan`, `eve` or `finn` and the required [API scopes](../spec/security.md#3-sign-in-sessions-and-tokens). `versionId` is an existing d20 fixture owned by `ada`. [Knave](knave.test.ts) publishes its own rules as part of the scenario.
- Use `json` for ordinary requests, `command` for writes that require an idempotency key, and `status` to check an expected status without reading the body. Use `refused` to read a refusal's message, latest revision and diagnostics, and `download` for image bytes. `json` and `command` default to HTTP 200. Pass an explicit `idempotencyKey` in the command body when testing retries. Use returned IDs and revisions, and deliberately reuse stale revisions when testing conflicts.
- A few routes are not for access tokens. `person.browser` sends the same person's requests with a browser session, and `display(secret)` those of a paired screen. Both have the same methods as an actor. `events(path)` opens a stream: `find` waits for an event that fits, and `ended` until the server ends the stream.
- Use ordinary TypeScript loops for repeated turns and `Promise.all` for requests at the same time. Call `phase` between groups of requests: the timeline shows its name. The third argument of `scenario` is a time limit in milliseconds or options (`timeoutMs`, `usesFixture`).
- The runner prints the last 20 requests on failure. Set `SWEETROLL_SCENARIO_TRACE=1` for the full timeline on any run. It includes actor, phase, route path, timing and status. It omits credentials, query strings and bodies.

How the app looks and works without a connection is tested in a browser, in `apps/web/tests/`.
