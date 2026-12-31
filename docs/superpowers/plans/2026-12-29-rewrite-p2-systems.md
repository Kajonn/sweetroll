# Rewrite P2: systems

**Status: ready to start.** Written on owner instruction 2026-12-29 ("Draft the
P2 plan"). Its three questions had clear answers and are settled (Section 2); no
question is open for the owner.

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

## 2. Decisions

The first draft put three questions to the owner, who answered on 2026-12-29:
"Only ask what you don't allready have a certain recommendation about". All three
had one, so they are settled as recommended. The owner can still change any of
them.

| ID | Question | Settled as |
|---|---|---|
| S1, [W21](../../../next/spec/decisions/W21-phase-gates-by-scenario.md) | **Exit gate.** The parent plan's gate was "All rules scenarios green against the new app". P2 cannot meet it, because each of the 12 rules scenarios also creates characters. | P2 ends on the system scenarios in Section 4. Each rules scenario moves to the first phase that can run it: 4 to P3, 7 to P4 and `knave` to P5. The parent plan is updated. |
| S2, [W22](../../../next/spec/decisions/W22-optional-key-on-draft-save.md) | **Draft save without a key.** The spec said that every edit takes an idempotency key. Draft saves take none in `/api/v1`, and `sweetroll-dnd5e` sends none. | The key is optional on the two draft saves. Archiving, recovering, sharing, deprecating and deleting take none, because repeating them is safe. |
| S3, [W23](../../../next/spec/decisions/W23-keep-v1-system-shapes.md) | **The `/api/v1` shapes.** The scenarios and `sweetroll-dnd5e` read the current fields and status codes. | Keep them, with two exceptions: the W20 error codes (`invalid_package` becomes `unprocessable`, with the diagnostics in `details`) and a preview response without `snapshotId` and `expiresAt`. |

Checking these against the current code corrected the first draft:

- Previews are stored for 24 hours today, but no route reads them. The editor uses
  the package in the response and makes the sample data itself. The rewrite
  returns the package and has no preview table.
- Semantic versions need not increase. A version number is used once per system;
  only a breaking change needs a higher major version than the most recently
  published one.
- Identical content is not refused. The checksum covers the new version's ID, so
  it always differs. The spec said otherwise and is corrected.
- `GET /systems` lists only the person's own systems. Public systems appear in
  the character creation options (P3).
- Only the owner can export a version, and only the owner can clone it. Starter
  templates are open to everyone.
- "Invalid but structurally safe" means that only formulas are wrong. A duplicate
  ID or a reference to something that does not exist refuses the save, as a
  document of the wrong shape does.
- The assessment covers the document alone. The comparison with the previous
  version happens when publishing.
- A deprecated version is refused for new use, not only hidden from selection.
- A field's default is not compared with its range. The publish-parity tool holds
  a fixture for it, so the rewrite keeps this unless it is changed on purpose.

`sweetroll-dnd5e` uses seven operations: `POST /systems/validate`,
`POST /systems`, `PUT /systems/{id}/draft`, `POST /systems/{id}/publish`,
`POST /characters`, `POST /characters/{id}/entries` and `GET /characters/{id}`.
It checks status codes and the fields `valid`, `diagnostics`,
`system.systemId`, `draft.revision` and `versionId`. It reads no error code
names. Its system steps keep working without changes; P3 covers its character
steps.

## 3. Tasks

Each task ends with its tests green, formatting and lint clean and budgets met,
as in the P0–P1 plan (Section 5). The scenarios are written first, against the
old app, so they define the behaviour that the rewrite then has to match.

| Task | Work | Done when |
|---|---|---|
| **P2.1 Scenarios first** | Write the scenarios of Section 4 against the old app: `system-authoring`, `extension-authoring` and `system-images`. Add a publish-parity tool, `next/tools/parity/publish.ts`. It sends every system document fixture in the repository through validate, create, save and publish on both apps. The fixtures are the `packages/rules` fixtures, Ember Trail, Knave and the examples in `docs/contracts/examples/`. It compares the diagnostics, previews and published packages, ignoring identifiers, timestamps and the checksums that cover them. | The three scenarios pass over HTTP against the old app in CI. The tool compares the old app with itself and reports no differences. |
| **P2.2 Contracts** | Create `packages/contracts`: TypeBox schemas for each route's parameters, body and responses. The server validates against them. `GET /api/v1/openapi.json` is generated from them and committed, and CI fails when the committed copy is stale. Move the identity routes into it. Add a tool that compares one operation's shapes with `docs/contracts/public-api-v1.json`. | The identity routes are validated from contracts, and a test fails for a route without a schema. The comparison runs in `npm test`, and it fails on a difference that W20 or W23 does not name. |
| **P2.3 Schema** | Add to the schema baseline: `systems` (kind `system` or `extension`, base system, owner, or none for seeded templates, name, access, lifecycle), `system_drafts` (one per system: revision, document, source checksum, base version for extensions) and `system_versions` (semantic version, checksum, package, release notes, compatibility findings, base version for extensions, lifecycle). Use the kernel tables for audit, receipts and art, and add the thumbnail's size to `assets` (W17 counts thumbnails). Do not carry over `preview_snapshots`, `system_audit_records`, `system_image_permissions`, `item_image_assets`, `item_image_receipts` or `idempotency_receipts`. | PostgreSQL tests show three things. The runtime role cannot change or delete a published package; only `lifecycle` can change. Deleting a system keeps its audit rows. An extension's base system cannot be deleted while the extension exists. |
| **P2.4 Loaders and cache** | Add PostgreSQL loaders for published system and extension versions, using `PackageCache` from `packages/rules`, and the composition loader. A version is checked against its schema and checksum on its first load only. Only reads outside a transaction fill the cache. Missing and corrupt rows are never cached, and a corrupt row is logged and answered with `internal`. | PostgreSQL tests: the first load verifies; a cache hit runs no query; an uncommitted version and a corrupt row are not cached; a composition is cached by its components' checksums; the byte limit evicts. |
| **P2.5 Policy** | `policy/systems.ts` is a pure function from a principal and a system to the rights to discover, use a version and author. Authoring, export and settings are the owner's. It follows the matrix in `security.md` Section 1 and the token scopes `systems:read` and `systems:write`. It returns the same status codes as the old app, which the scenarios check: `not_found` for what the person may not see. | A table test covers every role and visibility against every right, with session and token principals. |
| **P2.6 Create and save** | `POST /systems` creates a system blank, from a version (clone) or from an export (import, images included). `PUT /systems/{id}/draft` takes a document of up to 5 MiB, decodes it, assesses it and saves it with its revision, and returns the assessment in the same response. Its idempotency key is optional, so the command kernel gets a mode that stores no receipt. A draft with wrong formulas is saved with its findings; one with a wrong shape, a duplicate ID or a missing reference is refused. `POST /systems/validate` uses the `validate` budget. `GET /systems/{id}` returns the system, its draft and the assessment. | HTTP tests on PostgreSQL cover each way to create, a save with wrong formulas, each kind of refused document, a revision conflict, a replay with a key, a retry without one and the `validate` budget. |
| **P2.7 Preview** | `POST /systems/{id}/preview` compiles the current draft and returns the package with its draft revision. It needs a valid assessment, stores nothing and uses the `validate` budget. | The publish-parity tool reports no differences in previews, and an invalid draft is refused with its diagnostics. |
| **P2.8 Publish and versions** | Publish the exact draft revision. Compile, assess, canonicalize and checksum it outside the transaction. Then lock the draft, check the revision and source checksum again, and insert the immutable version. The rules: a semantic version is `X.Y.Z` and is used once per system; a change that breaks the most recently published version needs `acknowledgeBreaking` and a higher major version, checked again under the lock; an archived system cannot publish; publishing uses the `publish` budget. Also `GET /systems/{id}/versions` and `PATCH /system-versions/{id}` to deprecate a version. | One test per rule. The publish-parity tool reports no differences between the apps. |
| **P2.9 Export and import** | `GET /system-versions/{id}/export`, for the owner only, leaves out account identifiers and contains the template images, up to 16 MiB in total. An import is validated in full. | Exporting, importing and publishing again gives the same document. An export with a recomputed checksum and invalid content is refused, and so is one whose checksum does not match. Another person gets `not_found`. |
| **P2.10 Sharing, discovery and lifecycle** | `PUT /systems/{id}/sharing` (audited as `system_sharing_changed`). `GET /systems` lists the person's own systems, one page at a time. `PATCH /systems/{id}` archives and recovers, and also sets the access as today. `DELETE /systems/{id}` answers `conflict` while something uses the system: in P2 an extension, and from P3 and P4 characters and campaigns, through restricting foreign keys. `db:init` seeds the three starter templates; `GET /templates` lists them. | Tests for using a version at each access level, for cloning one (own systems and starter templates only), for an unchanged setting (no audit record), for audit after deletion and for the in-use refusal. |
| **P2.11 Reference data** | `GET /system-versions/{id}/reference-data` and `/{datasetId}`, for whoever may use the version, with the scope `characters:read` as today. The same data for readers of a character has its own route, in P3. | Tests for each access level. |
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
- `extension-authoring`: the 6 rows under "Extension authoring". These are
  create, list, read, save, preview and publish an extension; the scenario also
  covers its template art, sharing, archiving and deletion.
- `system-images`: the 7 rows under "System and extension template art".
- `public-contract`: `GET /api/v1/openapi.json`.

The following hold as well:

- The publish-parity tool reports no differences on any fixture.
- The `sweetroll-dnd5e` document validates and publishes on the new app.
- `next.yml` is green.

The 12 rules scenarios join the P3, P4 and P5 gates. The fixture that
the runner publishes for most scenarios goes through these same routes. So P2
is the first step for every scenario that runs against the new app.

## 5. Risks

| Risk | Mitigation |
|---|---|
| Old publish code holds behaviour that no test describes, such as the wording of diagnostics or details of breaking findings | The publish-parity tool compares diagnostics and packages for every fixture, not only the outcome |
| A 5 MiB document makes saving or publishing slow | Record the time for the `sweetroll-dnd5e` document on both apps in the P2.14 record. This is not a target |
| ClamAV is not in CI | Tests use a stub scanner. The real scanner is checked on the hosted deployment in P7, as for the old app |
| Better API shapes tempt the work | Under W23 they go on the list for after cutover |

## 6. Progress

| Task | State |
|---|---|
| P2.1 | Done. Eight scenarios in three files (`system-authoring`, `extension-authoring`, `system-images`) pass in-process and over HTTP against the old app. Together they call all 29 rows of the exit gate. `next/tools/parity/publish.ts` takes 37 fixtures through validate, create, save, preview, publish and export: 20 documents that publish, 1 with a default outside its range, 3 exports, and 13 that must fail. It also checks that the first server does with each fixture what the fixture is there for, so two servers cannot agree by failing alike. CI compares the old app with itself until P2.8. The parity inventory has areas for extension authoring and template art, and its coverage is recorded anew: 87 of 163 operations |
| P2.2 | Done. `packages/contracts` describes every P2 route and the identity routes. `mount(contract, handler)` is the only way to add a route; it checks access, limits and input, and in tests and development also the answer. A token without the scope now gets `insufficient_scope`. `openapi.json` is generated, committed and served at `GET /api/v1/openapi.json`. The contract comparison covers the 23 system operations of the old document and names two differences: W22 (a key on a draft save) and W23 (previews are not stored). Extension routes are absent from the old document, so the `extension-authoring` scenario covers their shapes. The kernel gained commands with an optional key, a check for a stored answer before costly work, and rejections found while saving |
| P2.3 | Done. `systems`, `system_versions` and `system_drafts` are in the schema baseline. The runtime role may change only a version's `lifecycle`; a trigger holds the schema's owner to the same rule, and lets a version go only with its system. `assets` counts thumbnails. A draft does not record who saved it, since only the owner can |
| P2.4 | Done. `features/systems/packages.ts` |
| P2.5 | Done. `policy/systems.ts` gives five rights: read, author, clone, discover and use |
| P2.6 | Done. `features/systems/`: create (blank, clone, import) and save. A document is assessed outside the transaction; the lock covers only the revision check and the writes. A creation that is replayed after its system was deleted answers `not_found` |
| P2.7 | Done. The parity tool showed one difference: the rewrite's refusals of a preview or publication name the place in the draft, where the current app sends an empty path. Settled as [W24](../../../next/spec/decisions/W24-refusals-name-the-place.md) |
| P2.8 | Done. Compiled and compared outside the transaction. Under the lock the command checks that the draft and the latest version are still the ones it used; if not, it answers `conflict`. The parity tool reports no other difference on 37 fixtures and now compares the two apps in CI |
| P2.9 | Done. Art in an import must match its package exactly. Each image is scanned and encoded again and becomes the importer's own |
| P2.10 | Done. `db:init` adds missing starter templates; the server no longer seeds them at startup, and the spec says so |
| P2.11 | Done |
| P2.12 | Done. `platform/images.ts`, `image-scanner.ts` and `asset-files.ts`, and `kernel/asset-store.ts`. An upload is recorded before its files are written and before a command attaches it, so whatever a crash leaves is an asset without references, which the sweep finds. `kernel/maintenance.ts` runs the sweep and removes old receipts, sessions and tokens, every hour in one replica at a time. ClamAV itself is not in CI; a stand-in daemon tests the protocol |
| P2.13 | Done. `features/extensions/` uses the same draft, publish and art code as systems |
| P2.14 | Done; all nine CI jobs passed on `7290145`. `public-contract` calls every documented operation with a token that lacks its scope and expects 403, never 404; a server test checks that every contract is served. Nine P2 scenarios run against both apps. The inventory shows what the rewrite serves: 34 of 163 rows. The `sweetroll-dnd5e` check is below |

**The `sweetroll-dnd5e` document (1.9 MiB), checked by hand on 2026-12-30.** It
validates, saves and publishes on both apps, and the packages are the same.
Median of four runs in ms, each app on the same machine and database server:

| | Validate | Create | Save | Read | Preview | Publish | Export |
|---|---|---|---|---|---|---|---|
| Current app | 142 | 15 | 305 | 181 | 366 | 434 | 135 |
| Rewrite | 147 | 14 | 284 | 170 | 297 | 332 | 202 |

The rewrite's first export of a version is slower because it decodes and checks
the stored package before it sends it; the process then keeps the package for
later reads.
