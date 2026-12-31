# Decisions

One record per decision. A record states the decision and what it changes; the
spec states the result. "Taken" means that the owner decided. "Settled as
recommended" means that the recommendation was clear and the owner asked not to
be consulted on such questions; the owner can change it.

## Rewrite decisions

| ID | Decision | Status |
|---|---|---|
| [W1](W01-parallel-rewrite.md) | Parallel rewrite with reuse; the current app is frozen | Taken 2026-12-15 |
| [W2](W02-keep-every-capability.md) | Keep every capability; screens may change | Taken 2026-12-15 |
| [W3](W03-one-api.md) | One API under `/api/v1` | Taken 2026-12-15 |
| [W4](W04-change-events.md) | Change events instead of polling | Taken 2026-12-15 |
| [W5](W05-rate-limits.md) | Reads counted in process, writes in PostgreSQL | Taken 2026-12-15 |
| [W6](W06-shared-kernel-tables.md) | Shared receipts, audit, activity and asset tables | Taken 2026-12-15 |
| [W7](W07-cache-and-outbox.md) | Server cache and outbox on the client | Taken 2026-12-15 |
| [W8](W08-ci-budgets.md) | Formatter, linter and budgets in CI | Taken 2026-12-15 |
| [W9](W09-spec-documentation.md) | `spec/` replaces `design_v2.md` at cutover | Taken 2026-12-15 |
| [W10](W10-same-repository.md) | Same repository | Taken 2026-12-15 |
| [W11](W11-runtime-database-role.md) | Runtime database role without DDL rights | Taken 2026-12-15 |
| [W12](W12-targets-are-gates.md) | Targets are cutover gates | Taken 2026-12-15 |
| [W13](W13-task-first-screens.md) | Task-first screens, with wireframes and a glossary that the owner approves | Taken 2026-12-15, approved 2026-12-30 (W43) |
| [W14](W14-rules-registries.md) | Rules-owned documents and registries | Taken 2026-12-15 |
| [W15](W15-idempotency-keys-per-user.md) | Idempotency keys unique per user | Taken 2026-12-28 |
| [W16](W16-receipt-lifetime.md) | Receipts replay 30 days; rejected commands keep none | Taken 2026-12-28 |
| [W17](W17-asset-quota-and-sweep.md) | One asset quota per uploader; sweep after 24 hours | Taken 2026-12-28 |
| [W18](W18-identity-routes-and-tokens.md) | Identity routes, token switch, cookie names | Taken 2026-12-28 |
| [W19](W19-request-budget-numbers.md) | Request budget numbers | Taken 2026-12-28 |
| [W20](W20-error-codes.md) | Error code names | Taken 2026-12-28 |
| [W21](W21-phase-gates-by-scenario.md) | A scenario gates the first phase that can run it | Settled as recommended 2026-12-29 |
| [W22](W22-optional-key-on-draft-save.md) | Draft saves take an optional idempotency key | Settled as recommended 2026-12-29 |
| [W23](W23-keep-v1-system-shapes.md) | System and extension routes keep their `/api/v1` shapes | Settled as recommended 2026-12-29 |
| [W24](W24-refusals-name-the-place.md) | A refused preview or publication names the place in the draft | Settled 2026-12-30 |
| [W25](W25-keep-v1-character-shapes.md) | Character routes keep their `/api/v1` shapes; one read serves the sheet | Settled as recommended 2026-12-30 |
| [W26](W26-one-rolls-table.md) | One table for all rolls; a roll's ID is made in its command | Settled as recommended 2026-12-30 |
| [W27](W27-keep-v1-campaign-shapes.md) | Keep the `/api/v1` shapes of the campaign routes | Settled as recommended 2026-12-30 |
| [W28](W28-members-get-forbidden.md) | A member who may not do something gets `403 forbidden` | Settled as recommended 2026-12-30 |
| [W29](W29-visibility-at-read.md) | Activity follows the visibility of its source | Settled as recommended 2026-12-30 |
| [W30](W30-current-template-only.md) | A campaign template keeps only its current content | Settled as recommended 2026-12-30 |
| [W31](W31-preview-keeps-private-notes.md) | A preview as a player leaves out that player's private notes | Settled from the spec 2026-12-30 |
| [W32](W32-export-is-a-read.md) | The export of a campaign is a read | Settled from W29 2026-12-30 |
| [W33](W33-scene-shapes.md) | Keep the `/api/v1` shapes of the scene routes; commands answer without the fog | Settled as recommended 2026-12-30 |
| [W34](W34-scene-bounds.md) | A scene holds 200 tokens and 50,000 dabs, as rows | Settled as recommended 2026-12-30 |
| [W35](W35-display-pictures.md) | A display's pictures are WebP of a bounded size, kept in memory | Settled as recommended 2026-12-30 |
| [W36](W36-who-hears-of-a-change.md) | A change names who may hear of it | Settled as recommended 2026-12-30 |
| [W37](W37-one-stream-for-a-table.md) | One event stream for a table, also for simulated dice | Settled as recommended 2026-12-30 |
| [W38](W38-bounds-for-displays.md) | Bounds for paired displays | Settled 2026-12-30 |
| [W39](W39-wait-for-a-connection.md) | A request waits up to 2 s for a database connection; clients spread their reconnects | Settled from measurements 2026-12-30 |
| [W40](W40-web-client-base.md) | React, Vite, TanStack Query and `wouter`; types from the contracts; components checked through their stories; a JavaScript budget | Settled with measurements 2026-12-30 |
| [W41](W41-one-record-per-character.md) | One stored record per character with its queue; the client estimates only what a person changes | Settled 2026-12-30 |
| [W42](W42-open-from-the-device.md) | A service worker keeps the app on the device; a script in the page asks for the first screen while the app loads; the server serves the client | Settled with measurements 2026-12-30 |
| [W43](W43-approved-screens.md) | The approved screens and words | Approved by the owner 2026-12-30 |
| [W44](W44-api-for-the-screens.md) | What the screens needed from the server | Settled 2026-12-30 |
| [W45](W45-screens-that-differ.md) | Where the screens differ from the current app | Settled 2026-12-30 |
| [W46](W46-preview-of-a-draft.md) | How the builder shows a draft in play | Settled 2026-12-30 |
| [W47](W47-every-wrong-formula.md) | A draft shows all its wrong formulas, not only the first | Settled 2026-12-30 |
| [W48](W48-reading-a-version.md) | A version of one's own system can be read as a document | Settled 2026-12-30 |
| [W49](W49-reads-for-the-campaign-screens.md) | Overview, session and named activity of a campaign, each in one read | Settled 2026-12-30 |
| [W50](W50-the-scene-on-the-displays.md) | A campaign has one scene on its displays, and they follow it | Settled 2026-12-31 |
| [W51](W51-how-dice-fall.md) | A throw is computed first and then shown; dice are as large as their place allows; 50 dice at most | Settled 2026-12-31 |
| [W52](W52-when-a-change-asks.md) | A change that overwrites nothing of others is sent again by itself; only the rest asks | Settled 2026-12-31 |

## Earlier owner decisions

Taken before the rewrite and recorded in `design_v2.md` and its plans. The spec
carries each one where the last column says.

| ID | Date | Decision | In the spec |
|---|---|---|---|
| H1 | 2026-09-09, 2026-09-14 | (OD-01) Discovery lists the person's own and public systems; `link` systems are usable from the exact version ID. Owners set `private`, `link` or `public` per system | [domain 4](../domain.md#4-drafts-validation-and-publishing) |
| H2 | 2026-09-09 | (OD-02) GMs see the full state of attached sheets, disclosed; no toggle. Owner-only notes and private rolls are separate | [domain 8.1](../domain.md#81-campaign), [security 1](../security.md#1-authorization) |
| H3 | 2026-09-09 | Invitations are tokens given out of band; email delivery is deferred | [domain 8.5](../domain.md#85-invitations-and-membership) |
| H4 | 2026-09-12 | Claim discovery and deleted-content recovery contracts | [domain 8.3](../domain.md#83-content-and-visibility), [8.4](../domain.md#84-characters) |
| H5 | 2026-10-27 | No app or database migrations before the first release tag | [product 10](../product.md#10-release-policy) |
| H6 | 2026-11-03 | System color presets and component styles; portraits, item art and scene backgrounds | [product 6.5](../product.md#65-visual-design-and-themes), [domain 8.8](../domain.md#88-images) |
| H7 | 2026-11-05 | Before the first release tag, all app and database state may be cleared | [product 10](../product.md#10-release-policy) |
| H8 | 2026-11-07 | Non-breaking rules upgrades and revert to the previous version; a breaking finding blocks only when it touches the character | [domain 6](../domain.md#6-pinned-rules-and-composition-changes) |
| H9 | 2026-11-07 | System extensions, decisions X1 to X13 of the extensions plan | [domain 7](../domain.md#7-extensions) |
| H10 | 2026-11-07 | Paired displays receive scene snapshots over server-sent events | [api 5](../api.md#5-real-time) |
| H11 | 2026-11-07 | Public API completion; six scopes; a write scope includes read | [security 3](../security.md#3-sign-in-sessions-and-tokens) |
| H12 | 2026-11-08 | Claiming an archived character is refused with `409` and keeps no receipt | [domain 8.4](../domain.md#84-characters) |
| H13 | 2026-11-08 | Pairing codes: 8 characters from 36, five minutes, single use; redemption budgets | [security 4](../security.md#4-request-budgets) |
| H14 | 2026-11-08 | No content pinning; Session shows the ten most recent items | [domain 8.2](../domain.md#82-session-board) |
| H15 | 2026-11-08 | Public link content is deferred | [domain 8.3](../domain.md#83-content-and-visibility) |
| H16 | 2026-11-08 | Recording physical dice results is deferred | [domain 8.6](../domain.md#86-rolls-and-activity) |
| H17 | 2026-11-08 | A recovery window with permanent purge is deferred; archived data is kept | [api 8](../api.md#8-storage) |
| H18 | 2026-11-10 | (OD-09) Rules coverage C1 to C13: the contract is replaced in place, rolls never change characters, players apply effects by hand, opposed rolls have no separate privacy layer, decks only draw and shuffle | [rules-language](../rules-language.md) |
| H19 | 2026-11-12 | Rules coverage GUI tests at three widths with twelve visual baselines | [product 8](../product.md#8-verification) |
| H20 | 2026-11-16 | Packages up to 5 MiB; multiclassing adds entries; shared formulas | [rules-language 1](../rules-language.md#1-package-outline), [2](../rules-language.md#2-expressions) |
| H21 | 2026-11-21 | A person may apply a saved roll to a resource (G5); the other SRD gap decisions as recommended | [domain 3](../domain.md#3-the-sheet) |
| H22 | 2026-11-21 | Third-party rules content lives outside this repository | [product 1](../product.md#1-workspaces), [domain 5](../domain.md#5-templates-and-reference-systems) |
| H23 | 2026-11-21 | Extension authoring and composition changes through the API | [domain 7](../domain.md#7-extensions) |
| H24 | 2026-11-24 | Session view E1 to E4: storage failure is its own state, tabs without the lock show the newer server view, errors are codes | [offline](../offline.md); the model is replaced by [W7](W07-cache-and-outbox.md) |
| H25 | 2026-12-01 | A superseded template revision does not keep its art on its own | [domain 8.8](../domain.md#88-images) |
| H26 | 2026-09-09 | (OD-04) Grammar 0.1 and its deferrals | Superseded by H18 |
| H27 | 2026-09-09 | The campaign backend could start before the player app was accepted | Superseded by [W1](W01-parallel-rewrite.md) |

## Open

| ID | Question | Needed for |
|---|---|---|
| OD-03 | Can several creators edit one draft? Deferred; only the owner edits | Not blocking |
| OD-05 | Which sign-in providers? Recommendation: OpenID Connect social sign-in plus email magic links | Release; hosted personal tokens |
| OD-06 | Business model | Not blocking; data ownership does not depend on it |
| OD-07 | Moderation and takedown before any public discovery | Public catalogs |
| OD-08 | Which open-licence systems ship as templates, after licence review | Release claims about shipped templates |
| D4 | Who performs the human visual checks of the rules coverage GUI | Human sign-off |
| P0.4 | Playtest of the current app and a ranked problem list | P6 screens |
