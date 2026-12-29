# Rewrite P2: systems

**Status: draft for owner review.** Written on owner instruction 2026-12-29
("Draft the P2 plan"). No P2 work starts until the owner approves this plan
and decides S1–S3 (Section 2).

Parent plan: [clean-slate rewrite](2026-12-02-clean-slate-rewrite.md), phase P2.
Previous phase: [P0–P1 implementation plan](2026-12-15-rewrite-p0-p1-implementation.md).
Behaviour is described in [`next/spec/domain.md`](../../../next/spec/domain.md)
Sections 1–7, [`rules-language.md`](../../../next/spec/rules-language.md) and
[`api.md`](../../../next/spec/api.md) Sections 3, 7 and 8.

## 1. Scope

The parent plan's P2 row lists: drafts, assessment, preview, publish, versions,
export and import, sharing, lifecycle, themes and item art, extensions,
compositions and shared formulas. This plan covers the server and the API for
these. The system builder screens are built in P6, from the P0.5 wireframes.

**Starting from P1.** Two things in the parent plan's P1 were not built, and P2
needs both first:

- `packages/contracts`: TypeBox schemas for requests and responses, from which
  the OpenAPI document and the client types are generated. Today the identity
  routes declare their schemas inline.
- The PostgreSQL package loaders and the package cache in the server (P1.4
  listed them). `packages/rules` already has the cache class and the loader
  interfaces.

**Needs no server work of its own:**

- **Themes.** A system's color preset and component style are part of the
  document's `presentation`. They are saved with the draft and published with the
  version.
- **Shared formulas.** `packages/rules` compiles them. Assessment and publishing
  check them like any other expression.

Both are proved by the publish-parity check in P2.1.

**Compositions in P2** means loading the effective package (a base version plus
extension versions) and caching it by the components' checksums (`api.md`
Section 7). The composition commands and their checks need characters and
campaigns, so they follow the parent plan's rows: characters in P3, campaigns
in P4.

**Not in P2:** characters, rolls and portraits (P3); campaigns, campaign
templates and campaign extensions (P4); scene images (P5). Several creators
editing one draft stays deferred (OD-03). Which open-licence starter systems
ship stays open (OD-08); P2 seeds the same three starter templates as the old
app.

## 2. Decisions for the owner

| ID | Question | Recommendation |
|---|---|---|
| S1 | **Exit gate.** The parent plan's gate is "All rules scenarios green against the new app". P2 cannot meet it on its own. Each of the 12 rules scenarios also creates characters: 4 need only standalone characters (`resources`, `rules-data`, `rules-grammar`, `rules-outcomes`), 7 also need campaigns (`card-decks`, `custom-dice`, `dice-pool`, `dynamic-pools`, `ember-trail`, `extensions`, `opposed-rolls`) and `knave` also needs scenes. | Make the P2 gate the system scenarios in Section 4, run against both apps. Move each rules scenario to the first gate where it can run: 4 to P3, 7 to P4 and `knave` to P5. Update the parent plan's gates to match. |
| S2 | **Draft save without a key.** The spec says every edit that can be retried takes an idempotency key. `PUT /systems/{id}/draft` and `PATCH /systems/{id}` take none in `/api/v1`, and `sweetroll-dnd5e` saves drafts without one. | Accept an optional key on both. With a key, a retry replays. Without one, the revision check makes a retry fail with `conflict`, and the client reloads. Change `api.md` Section 3 to say so. |
| S3 | **Keep the `/api/v1` shapes.** The scenarios and `sweetroll-dnd5e` read the current field names and status codes. | Keep the request and response shapes of the system and extension routes as `/api/v1` has them. The one change is the decided error codes (W20): `invalid_package` and `invalid_value` become `unprocessable`, with the diagnostics in `details`, and `export_too_large` becomes `too_large`. The twelve extension and composition routes that the old OpenAPI file leaves out are documented as they are. Better shapes go on the list for after cutover. |

`sweetroll-dnd5e` uses seven operations: `POST /systems/validate`,
`POST /systems`, `PUT /systems/{id}/draft`, `POST /systems/{id}/publish`,
`POST /characters`, `POST /characters/{id}/entries` and `GET /characters/{id}`.
It checks status codes and the fields `valid`, `diagnostics`,
`system.systemId`, `draft.revision` and `versionId`. It reads no error code
names. Under S3 it keeps working without changes.

## 3. Tasks

Each task ends with its tests green, formatting and lint clean and budgets met,
as in the P0–P1 plan (Section 5). The scenarios are written first, against the
old app, so they define the behaviour that the rewrite then has to match.

| Task | Work | Done when |
|---|---|---|
| **P2.1 Scenarios first** | Write the scenarios of Section 4 against the old app: `system-authoring`, `extension-authoring` and `system-images`. Add a publish-parity tool, `next/tools/parity/publish.ts`. It sends every system document fixture in the repository through validate, create, save and publish on both apps. The fixtures are the `packages/rules` fixtures, Ember Trail, Knave and the examples in `docs/contracts/examples/`. It compares the diagnostics and the published packages, ignoring identifiers and timestamps. | The three scenarios pass over HTTP against the old app in CI. The tool runs against the old app on its own and reports no differences. |
| **P2.2 Contracts** | Create `packages/contracts`: TypeBox schemas for each route's parameters, body and responses. The server validates against them. `GET /api/v1/openapi.json` is generated from them and committed, and CI fails when the committed copy is stale. Move the identity routes into it. Add a tool that compares one operation's shapes with `docs/contracts/public-api-v1.json`. | The identity routes are validated from contracts, and a test fails for a route without a schema. The comparison runs in `npm test`, and every difference it lists is an expected one. |
| **P2.3 Schema** | Add to the schema baseline: `systems` (kind `system` or `extension`, base system, owner, or none for seeded templates, name, access, lifecycle), `system_drafts` (one per system: revision, document, source checksum, base version for extensions), `system_versions` (semantic version, checksum, package, release notes, compatibility findings, base version for extensions, lifecycle) and `preview_snapshots` (expire after 24 hours, pruned with receipts). Use the kernel tables for audit, receipts and art, and add the thumbnail's size to `assets` (W17 counts thumbnails). Do not carry over `system_audit_records`, `system_image_permissions`, `item_image_assets`, `item_image_receipts` or `idempotency_receipts`. | PostgreSQL tests show three things. The runtime role cannot change or delete a published package; only `lifecycle` can change. Deleting a system keeps its audit rows. An extension's base system cannot be deleted while the extension exists. |
| **P2.4 Loaders and cache** | Add PostgreSQL loaders for published system and extension versions, using `PackageCache` from `packages/rules`, and the composition loader. A version is checked against its schema and checksum on its first load only. Only reads outside a transaction fill the cache. Missing and corrupt rows are never cached, and a corrupt row is logged and answered with `internal`. | PostgreSQL tests: the first load verifies; a cache hit runs no query; an uncommitted version and a corrupt row are not cached; a composition is cached by its components' checksums; the byte limit evicts. |
| **P2.5 Policy** | `policy/systems.ts` is a pure function from a principal and a system to the rights to discover, read, use a version, author and manage. It follows the matrix in `security.md` Section 1 and the token scopes `systems:read` and `systems:write`. It returns the same status codes as the old app, which the scenarios check: `not_found` for what the person may not see. | A table test covers every role and visibility against every right, with session and token principals. |
| **P2.6 Create and save** | `POST /systems` creates a system blank, from a version (clone) or from an export (import, images included). `PUT /systems/{id}/draft` takes a document of up to 5 MiB, decodes it, assesses it and saves it with its revision, and returns the assessment in the same response. A draft that is invalid but structurally safe is saved. `POST /systems/validate` uses the `validate` budget. `GET /systems/{id}` returns the system, its draft and the assessment. | HTTP tests on PostgreSQL cover each way to create, an invalid but safe save, an unsafe document refused, a revision conflict, a replay and the `validate` budget. |
| **P2.7 Preview** | `POST /systems/{id}/preview` stores a snapshot of the assessed draft revision with deterministic sample data. It needs a valid assessment. | For every fixture, the preview equals the old app's preview, ignoring identifiers and timestamps. |
| **P2.8 Publish and versions** | Publish the exact draft revision. Compile, assess, canonicalize and checksum it outside the transaction. Then lock the draft, check the revision and source checksum again, and insert the immutable version. The rules: the semantic version must be higher than every earlier version; a breaking change needs `acknowledgeBreaking` and a higher major version; the same semantic version or identical content is refused; an archived system cannot publish; publishing uses the `publish` budget. Also `GET /systems/{id}/versions` and `PATCH /system-versions/{id}` to deprecate a version. | One test per rule. The publish-parity tool reports no differences between the apps. |
| **P2.9 Export and import** | `GET /system-versions/{id}/export` leaves out account identifiers and contains the template images. An import is validated in full. | Exporting, importing and publishing again gives the same document. An export with a recomputed checksum and invalid content is refused, and so is one whose checksum does not match. |
| **P2.10 Sharing, discovery and lifecycle** | `PUT /systems/{id}/sharing` (audited as `system_sharing_changed`). `GET /systems` lists the person's own systems and public ones, one page at a time; `link` systems are not listed. `PATCH /systems/{id}` archives and recovers. `DELETE /systems/{id}` answers `conflict` while something uses the system: in P2 an extension, and from P3 and P4 characters and campaigns, through restricting foreign keys. `db:init` seeds the three starter templates; `GET /templates` lists them. | Tests for discovery and use with each access level, for audit after deletion and for the in-use refusal. |
| **P2.11 Reference data** | `GET /system-versions/{id}/reference-data` and `/{datasetId}`, for whoever may use the version. P3 adds the people who may read a character on it. | Tests for each access level. |
| **P2.12 Images and item art** | An image pipeline in the server platform. It checks the type by content, allows up to 5 MiB and 4096 px, scans with ClamAV (a stub scanner in tests and CI) and makes derivatives and a thumbnail with `sharp`, the old app's dependency. Files go to a durable directory: write, sync and rename; removed after commit; swept by W17. Routes: `PUT`, `GET` and `DELETE /systems/{id}/templates/{templateId}/image`, and downloads of draft and version images and thumbnails. A published version keeps its exact art. The quota follows W17. | PostgreSQL and file tests cover a rejected type, an infected file, the quota at its limit, art kept after a replacement and the sweep. `system-images` passes against the new app. |
| **P2.13 Extensions** | `POST /systems/{id}/extensions` creates an extension on a published base version. Also `GET /systems/{id}/extensions`, `GET /extensions/{id}`, and save, preview and publish for its draft. A published version records its base version and is compared with the extension's previous version. Template art works as for systems. Its formulas use the base version's character fields. | `extension-authoring` passes against the new app. |
| **P2.14 Exit** | Write the `public-contract` scenario: every route the rewrite serves is in `openapi.json`. Run all P2 scenarios against both apps. Check `sweetroll-dnd5e` by hand: build its document from a clone, then validate, create, save and publish it on the new app. Its character steps wait for P3, and the document is not committed (H22). Regenerate the parity inventory with the rows that the new app now passes. | The exit gate in Section 4 is met. |

## 4. Exit gate

The following pass over HTTP against both apps in CI:

- `system-authoring`: the 16 rows under "Systems, versions and templates" in the
  parity inventory. These are create (blank, clone or import), save with
  assessment, validate, preview, publish with the semantic-version and breaking
  rules, versions, deprecation, export, sharing and discovery, archive, recover
  and delete, starter templates and reference data.
- `extension-authoring`: create, list, read, save, preview and publish an
  extension, with template art.
- `system-images`: the system template image rows under "Images".
- `public-contract`: `GET /api/v1/openapi.json`.

The following hold as well:

- The publish-parity tool reports no differences on any fixture.
- The `sweetroll-dnd5e` document validates and publishes on the new app.
- `next.yml` is green.

With S1, the 12 rules scenarios join the P3, P4 and P5 gates. The fixture that
the runner publishes for most scenarios goes through these same routes. So P2
is the first step for every scenario that runs against the new app.

## 5. Risks

| Risk | Mitigation |
|---|---|
| Old publish code holds behaviour that no test describes, such as the wording of diagnostics or details of breaking findings | The publish-parity tool compares diagnostics and packages for every fixture, not only the outcome |
| A 5 MiB document makes saving or publishing slow | Record the time for the `sweetroll-dnd5e` document on both apps in the P2.14 record. This is not a target |
| ClamAV is not in CI | Tests use a stub scanner. The real scanner is checked on the hosted deployment in P7, as for the old app |
| Better API shapes tempt the work | Under S3 they go on the list for after cutover |

## 6. Progress

| Task | State |
|---|---|
| P2.1–P2.14 | Not started; this plan waits for owner approval |
