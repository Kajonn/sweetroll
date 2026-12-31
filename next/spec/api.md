# API and server

## 1. One API

- The browser and scripts call the same `/api/v1` routes, mounted under `/api`
  in every environment, tests included (decision
  [W3](decisions/W03-one-api.md)). A session cookie and a bearer token both
  become one principal; token scopes only narrow it
  ([security](security.md#3-sign-in-sessions-and-tokens)).
- Routes that only make sense in a browser are part of the same API: sign-in,
  sign-out, one session read (user and preferences), preference changes,
  personal-token management (browser sessions only) and display pairing
  confirmation. Development sign-in is `/api/dev/signin`.
- The schemas are written once in `packages/contracts`; the OpenAPI document and
  the web client types are generated from them. The generated document is the
  authoritative route list. The parity inventory
  ([parity-inventory](parity-inventory.md)) maps every route of the current app
  to its replacement.
- Reads are resource-oriented and shaped for screens where that saves calls:
  `GET /characters/{id}/play` answers the sheet, its view, art, decks and
  applicable rolls together (decision
  [W25](decisions/W25-keep-v1-character-shapes.md)). Behaviour that must apply rules atomically is a command
  route. Each route calls one feature command or read; the HTTP layer does no
  authorization, validation or ordering of its own.
- Lists that can grow without bound use cursor pagination with a stable order.
  Filters apply before paging. A cursor is bound to the actor, the resource and
  the query, and every page is authorized again.
- Exports of systems, characters and campaigns are bounded synchronous
  responses in documented formats; there are no stored export jobs.
- The [guide](../docs/api/README.md) is for people who write programs, with two
  that run. The
  [5e SRD system](https://github.com/Kajonn/sweetroll-dnd5e) is published
  through this API only.

## 2. Errors

Every error has a stable `code`, a readable `message`, the `requestId` and,
where useful, field paths.

| Code | HTTP | When |
|---|---|---|
| `bad_request` | 400 | The body, query or parameters do not match the schema, or a request changes more than one thing at once |
| `unauthenticated` | 401 | No valid session or token |
| `forbidden` | 403 | The person's role does not allow the command |
| `insufficient_scope` | 403 | The token lacks a scope the route needs |
| `not_found` | 404 | The resource does not exist or the caller may not know it exists |
| `conflict` | 409 | The expected revision is stale (the error carries the latest revision and a non-sensitive summary), or the state blocks the command |
| `idempotency_mismatch` | 409 | A key was reused with different input |
| `too_large` | 413 | The body is over the route's size limit |
| `unprocessable` | 422 | A package or value fails validation, with ordered diagnostics (stable codes and document paths), or evaluation ran out of budget (`budget_exceeded`); nothing is saved |
| `rate_limited` | 429 | A request budget is spent; `Retry-After` is set |
| `internal` | 500 | An unexpected failure; details are only in the logs |
| `temporarily_unavailable` | 503 | The database is unreachable or a budget check failed; `Retry-After` is set |

A `conflict` for a stale revision has `details.latestRevision`. An
`unprocessable` package has `details.diagnostics`, each with a code, a message, a
JSON Pointer into the document and a severity.

The current app names some of these differently (`stale_revision`,
`unauthorized`); the rewrite uses the names above.

- Inaccessible resources read as `not_found` unless revealing their existence is
  intended.
- Unexpected exceptions are reported with the operation name and request ID;
  every 5xx is logged. Logged errors keep only allow-listed fields: type,
  message, stack, code, constraint and status code.
- Lost PostgreSQL connections (pool timeout, terminated connection, SQLSTATE
  class 08, 53300, 57P01 to 57P03) map to `temporarily_unavailable`.

## 3. Commands

Every mutation runs the same steps in one short transaction:

1. find a receipt for the idempotency key; the same input returns the stored
   result, different input returns `idempotency_mismatch`;
2. load and lock the aggregate; missing or inaccessible returns `not_found`;
3. authorize the principal against the aggregate;
4. check the expected revision (`conflict` on mismatch);
5. decide the outcome with a pure function, which may call the rules package;
6. save, then append the audit record, the activity entries and the receipt;
7. queue change notifications, delivered after commit;
8. return the result with the new revision.

- Every mutation that can be retried takes an idempotency key: creates, rolls,
  actions, invitations, exports, uploads and edits. Keys are unique per user
  (decision [W15](decisions/W15-idempotency-keys-per-user.md)). A draft save
  accepts a key but does not require one, and commands that only set a system's
  or version's state take none
  (decision [W22](decisions/W22-optional-key-on-draft-save.md)).
- Receipts replay for 30 days and are then pruned; a rejected command keeps no
  receipt (decision [W16](decisions/W16-receipt-lifetime.md)).
- Mutable records carry an integer revision. Resource changes and rule actions
  are server-side commands, never read-modify-write patches from the client. The
  same rule protects a GM's several devices.
- Packages come from the in-process cache, so evaluation inside the transaction
  stays short. Character commands never start from a publication, and
  publishing never changes a character or campaign.
- **Sheet commands** (fields, resources, entries, actions, pushes and applied
  rolls) read the character and its rules, open the transaction, lock the
  character and resolve the intent against the locked state. A character that
  got other rules in between has a new revision, so the command is refused as
  stale. The revision grows only when a stored value changed; a roll alone
  leaves it.
- **Composition changes** are planned outside the transaction, from the revision
  that the command names. The transaction locks the systems and then the
  versions that the character moves to, and checks once more that the person may
  use them.
- **Pictures** have a revision of their own. The image is checked and stored
  first, and goes again if the command that attaches it fails. A retry is
  answered as before only while its picture is still the current one.
- **Draft save** checks the revision, decodes the bounded document and assesses
  it, then locks, checks the revision again, replaces the draft, bumps the
  revision and appends audit in the transaction.
- **Publication** reads the exact draft revision, compiles, assesses,
  canonicalizes and checksums it outside the transaction, then locks the draft,
  checks its revision and source checksum again, enforces semantic-version and
  lifecycle rules and inserts the immutable version. Database permissions and a
  trigger reject updates to published package bytes.
- **Evaluation** loads an immutable package, decodes state and intent, applies
  field, action and resource constraints, resolves defaults and computed values,
  evaluates validations and dice, and returns the complete next state and view
  without saving anything. Intents are observe, initialize, set, bump, adjust,
  set resource, action and push. Callers never receive syntax trees or apply
  patches.

## 4. Reads

- Protected responses are `Cache-Control: no-store`.
- Every read checks current permissions, including the replay of a receipt.
- A token never sees more than the same person sees in the browser, because
  both use the same routes and policy.
- Version reads, exports and reference data are allowed to anyone who may use
  the version or read a character on it.

## 5. Real time

- `GET /api/v1/campaigns/{id}/events` and `GET /api/v1/characters/{id}/events`
  are server-sent event streams that carry only `{ type, id, revision }`. The
  client then refetches through normal authorized reads, so no private payload
  reaches a shared channel (decision [W4](decisions/W04-change-events.md)).
  Polling is not used; a slow fallback refresh of about 60 seconds covers lost
  connections.
- Changes are signalled with PostgreSQL `pg_notify` inside the command
  transaction, carrying internal IDs and revisions only, so a rolled-back write
  sends nothing. Each process holds one dedicated `LISTEN` connection, separate
  from its request pool, and subscribes before loading a stream's first state.
- **Display stream.** A paired display opens `GET /api/v1/displays/{id}/events`
  with its display secret in the `X-Display-Secret` header and no cookies. It
  follows the scene that a GM shows (decision
  [W50](decisions/W50-the-scene-on-the-displays.md)). Each `scene` event is the
  whole scene as this display may see it: scene revision, image revision, map URL
  and the visible tokens that stand in the open. `nothing` says that no scene is
  shown, and `revoked` ends the stream. With `/scenes/{sceneId}/events` instead it
  gets one scene of the campaign, whether it is shown or not.
  Heartbeats never query PostgreSQL.
  - What changes while the scene is read is read once afterwards. A slow display
    gets only the latest state, and one that stays behind for 30 seconds is
    disconnected.
  - When the listening connection is lost, every stream closes and new streams
    get `503` until it is back. Clients wait a random time of up to 3 s before
    they connect again and read what they show (decision
    [W39](decisions/W39-wait-for-a-connection.md)).
  - Displays reconnect with jittered backoff, start
    from the scene as it is and stop retrying a revoked credential until paired
    again.
  - Each display may hold two streams per process.
- **Display pictures** (decision [W35](decisions/W35-display-pictures.md)). A
  scene's image revision changes only with fog edits or a different background,
  so moving a token causes no new map download. The map is drawn when a display
  asks for it: hidden pixels are painted black in the full size, then it is made
  smaller and sent as WebP. Token art is WebP of at most 1,024 px, and its URL
  stays the same while the token moves. Drawn pictures are kept in memory up to
  64 MiB; each is drawn once for everyone who waits for it, two at a time. What
  the display may see is checked before any bytes are looked up, and again when
  the picture had to be drawn. Display image bytes are `private, no-store`.
- **Refusals.** A wrong secret, a revoked display, another campaign's scene and a
  hidden token all answer the same `404`. A display has a read budget of its own;
  what is asked in vain is charged to the IP address.
- The display clears its frame on a new image revision and shows the new map
  and its tokens once the bytes arrive; superseded loads are cancelled.

## 6. Authoritative dice

Dice derive from an HMAC, keyed by a server secret, of the roll's ID. The server
makes the ID in the command and saves it with the roll and the receipt in one
transaction (decision [W26](decisions/W26-one-rolls-table.md)). Clients cannot
supply it. A retry gets the stored result; after a failed transaction nothing was
saved or shown. Previews use an
explicit deterministic seed and are marked as not authoritative.

## 7. Package cache

Each process keeps decoded and verified packages, and compositions of a base
with extensions, in a bounded LRU keyed by version ID (compositions by their
component checksums), with limits on entries and approximate bytes. A version is
read, schema-checked and checksum-verified on its first load only. Only reads
outside a transaction fill the cache, so an uncommitted version is never cached;
missing and corrupt rows are never cached. The cache is not an existence or
authorization check. Cached packages are shared and frozen.

## 8. Storage

- One PostgreSQL database. `apps/server/schema/schema.sql` is the authoritative list of
  tables. Relational columns hold identifiers, ownership, membership, lifecycle,
  authorization selectors, versions, timestamps and queried metadata.
- JSONB holds what the rules define: the system package, the character state and
  the rules-owned result documents, each with a schema version. They are
  validated against the pinned package on every write. Visibility and ownership
  stay outside JSON so authorization queries are explicit and indexed.
- Shared kernel tables (decision [W6](decisions/W06-shared-kernel-tables.md)):
  `command_receipts`, `audit_log` (scope type and ID kept as values, so audit
  survives deletion), `activity` (campaign, character, note and roll IDs; who may see an entry
  follows from those when it is read, decision
  [W29](decisions/W29-visibility-at-read.md)),
  `assets` with `asset_refs`. A composition is stored on the character or
  campaign row, current and previous. `character_versions` names every version in
  the two, and the foreign key keeps those versions from being deleted.
- `rolls` holds every roll, whether it can be pushed or not, with its parent
  when it is a push; at most one push of a roll exists. `deck_states` holds the
  order of the cards that are left in a deck.
- `db:init` runs as a role that owns the schema; the server runs as a role
  without DDL rights (decision [W11](decisions/W11-runtime-database-role.md)).
  Initialization is transactional and serialized, and repeated startup keeps
  data.
- **Before the first release tag** there is no migration history, runner,
  backfill or repair: edit the schema and recreate disposable databases
  ([product](product.md#10-release-policy)). `db:init` adds missing starter
  templates without rewriting existing versions.
- **Pool and timeouts.** One request pool per process: `DATABASE_POOL_MAX`
  connections (default 10) and `DATABASE_CONNECT_TIMEOUT_MS` (default 2 s) to
  get one (decision [W39](decisions/W39-wait-for-a-connection.md)). Every pooled session gets `statement_timeout`
  (`DATABASE_STATEMENT_TIMEOUT_MS`, default 30 s), `lock_timeout`
  (`DATABASE_LOCK_TIMEOUT_MS`, default 10 s) and
  `idle_in_transaction_session_timeout`
  (`DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS`, default 60 s); `0` leaves a timeout
  to the server default. The defaults are well above the longest legitimate
  work (5 MiB publication, exports, prune batches, images, load tests).
  `db:init` and the `LISTEN` connection use their own clients without these
  settings. A client whose session ends between queries is logged, not fatal.
- **Transactions** use shared helpers: begin with the chosen isolation and read
  mode, run, commit; on failure roll back and rethrow the original error. A
  client whose rollback failed is discarded. Transactions that can release an
  asset run at READ COMMITTED.
- **Retention.**
  - Images that nothing has referred to for 24 hours are removed by the same
    job (decision [W17](decisions/W17-asset-quota-and-sweep.md)).
  - Expired operational records (receipts, expired or
    revoked sessions and tokens, unaccepted invitations past expiry, display
    codes, revoked displays and throws of simulated dice) are deleted 7 days after
    they become unusable, in bounded batches, by one replica at a time under an advisory lock, every
    `SWEETROLL_PRUNE_INTERVAL_MS` (default 1 hour, 0 disables). Accepted and
    revoked invitations, audit, activity, rolls and user content are outside
    this rule.
  - Archived systems, campaigns, characters and content are kept and can be
    recovered. A recovery window with permanent purge is deferred (decision
    H17); permanent deletion must be designed before real users, for privacy
    requests.
  - Published packages are kept while anything uses them.
  - Audit and activity payloads keep sensitive content to a minimum.
  - Daily encrypted backups with point-in-time recovery; a restore drill at
    least every quarter.

## 9. Operations

- One deployable app and one PostgreSQL database. There is no Redis, message
  broker, separate rules service or object store; images live on a provisioned
  durable volume, and metadata and bytes are backed up and restored together. A
  second storage adapter or a worker process needs a concrete consumer first.
  The deployment is settled at cutover (phase P7 of the rewrite plan).
- `GET /health/live` answers while the process runs. `GET /health/ready`
  answers 200 only when PostgreSQL is reachable and the schema is initialized.
- `GET /metrics` needs a separate scraper token and is off by default.
- The server starts without waiting for the database; readiness reports an
  outage or a missing schema and recovers.
- Images need two settings: `SWEETROLL_MEDIA_DIR`, the durable directory
  (default `data/media`), and `SWEETROLL_CLAMD_HOST` with
  `SWEETROLL_CLAMD_PORT` (default 3310), the ClamAV daemon on a private network.
  Without a scanner, uploads answer `temporarily_unavailable`.
  `SWEETROLL_IMAGE_SCANNING=false` accepts images unscanned for development and
  tests; production refuses to start with it.
- Logs are structured and allow-listed. Each successful token command writes an
  audit log line with operation, account and request ID, never request bodies.
