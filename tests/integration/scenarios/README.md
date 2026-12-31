# Sweetroll API scenarios

## Run locally

From the repository root, use Node.js 24 and start the repository's test PostgreSQL service.

```sh
npm ci
docker compose up -d --wait postgres
export TEST_DATABASE_URL=postgres://sweetroll:sweetroll@localhost:5432/sweetroll
npm run test:scenario                         # all scenarios
npm run test:scenario -- -t Knave             # one scenario by title
SWEETROLL_SCENARIO_TRACE=1 npm run test:scenario -- -t Knave
```

You can also point `TEST_DATABASE_URL` at an existing test database using a role that can create schemas. The runner starts Fastify in-process, issues scoped test tokens, and creates and drops an isolated schema and temporary image storage for each scenario.

## Run against a server over HTTP

Set `SWEETROLL_SCENARIO_BASE_URL` and the runner sends every request over HTTP to that server instead. People sign in through the development sign-in route and get their tokens over HTTP. Each scenario signs in fresh people (`code-ada-<8 hex digits>`), and scenarios that read `versionId` first publish the d20 fixture through `/api/v1`. Each scenario also names an address of its own in `X-Forwarded-For`; start the rewrite with `TRUSTED_PROXY_CIDRS=127.0.0.1`, or all scenarios share the limits of one address and later ones get `429`.

```sh
# The current app, composed as the harness composes it, on a port:
npm run scenario:serve                        # prints the base URL
SWEETROLL_SCENARIO_BASE_URL=http://127.0.0.1:<port> \
SWEETROLL_SCENARIO_RESET_PATH=/__test/reset-rate-limits npm run test:scenario

# The rewrite in next/ (see next/README.md to start it):
SWEETROLL_SCENARIO_BASE_URL=http://127.0.0.1:3000 SWEETROLL_SCENARIO_TARGET=next npm run test:scenario
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `SWEETROLL_SCENARIO_TARGET` | `old` | `old` is the current app, `next` the rewrite. A scenario runs only against the targets it lists. |
| `SWEETROLL_SCENARIO_SIGNIN_PATH` | `/dev/signin` (old), `/api/dev/signin` (next) | Development sign-in route |
| `SWEETROLL_SCENARIO_TOKENS_PATH` | `/me/personal-tokens` (old), `/api/v1/personal-tokens` (next) | Token issuance route |
| `SWEETROLL_SCENARIO_API_PREFIX` | `/api/v1` | Prefix added to every scenario path |
| `SWEETROLL_SCENARIO_RESET_PATH` | unset | A POST here resets rate limits when a scenario asks for it; unset means no reset |

A scenario runs against the current app only unless it says otherwise. Pass options as the third argument to run it against the rewrite too, once the rewrite has the feature: `scenario(name, play, { targets: ["old", "next"] })`. Add `usesFixture: false` when the scenario never reads `versionId`.

## Add a scenario

Add `tests/integration/scenarios/<name>.test.ts`. Vitest discovers it for both `test:scenario` and the normal integration suite. Copy the example below, give the scenario a unique title, and run `npm run test:scenario -- -t '<unique title>'`.

```ts
import { expect } from "vitest";
import { scenario } from "./runner.js";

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

For an API operation you haven't used, open the [OpenAPI contract](../../../docs/contracts/public-api-v1.json) and look up the path and HTTP method under `paths`. Read `x-required-scopes`, `requestBody`, and `responses` for the token scopes, payload, and expected status. The runner adds `/api/v1` to paths for you. The [API quickstart](../../../docs/api/v1.md#play-campaigns-and-scenes) lists common routes and revision rules.

## Runner helpers

- Use `actor` with `ada`, `bob`, `cara`, `dan`, `eve` or `finn` and the required [API scopes](../../../docs/api/v1.md). `versionId` is an existing d20 fixture owned by `ada`. [Knave](knave.test.ts) publishes its own rules as part of the scenario.
- Use `json` for ordinary requests, `command` for writes that require an idempotency key, and `status` to check an expected status without reading the body. Use `refused` to read a refusal's message, latest revision and diagnostics, which works for both apps, and `download` for image bytes. `json` and `command` default to HTTP 200. Pass an explicit `idempotencyKey` in the command body when testing retries. Use returned IDs and revisions, and deliberately reuse stale revisions when testing conflicts.
- A few routes are not for access tokens. `person.browser` sends the same person's requests with a browser session, and `display(secret)` those of a paired screen. Both have the same methods as an actor. `events(path)` opens a stream: `find` waits for an event that fits, and `ended` until the server ends the stream.
- Use ordinary TypeScript loops for repeated turns and `Promise.all` for overlapping requests. Call `phase` between groups of requests to label the timeline. Knave passes `{ resetRateLimits: true }` at its existing phase boundaries so it can run without minute-long pauses. Leave quotas active when testing pacing or rate limits. The optional third `scenario` argument is a timeout in milliseconds or an options object (`timeoutMs`, `targets`, `usesFixture`).
- The runner prints the last 20 requests on failure. Set `SWEETROLL_SCENARIO_TRACE=1` for the full timeline on any run. It includes actor, phase, route path, timing and status. It omits credentials, query strings and bodies.

Scenarios exercise `/api/v1` against real PostgreSQL, in-process or over HTTP. Use the existing browser and streaming suites for the GUI, offline clients, and what a stream does when it is slow or the server stops.
