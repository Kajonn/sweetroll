# Spec

The present-tense specification of Sweetroll as the rewrite builds it. It
replaces `design_v2.md` at cutover (decision [W9](decisions/W09-spec-documentation.md)); until then the design stays
the source for the current app. History lives in git and in the
[decision log](decisions/README.md).

| File | Contents |
|---|---|
| [product](product.md) | Purpose, scope limits, roles, screens, journeys, layout, quality targets, release policy and gates |
| [domain](domain.md) | Systems, sheets, publishing, rules versions, extensions, campaigns, characters, scenes, images and items |
| [rules-language](rules-language.md) | Package outline, expressions, dice, rolls, decks and budgets |
| [grammar](grammar.md) | Every form of an expression, with its types and limits |
| [api](api.md) | The one API, errors, commands, reads, real time, dice, storage and operations |
| [offline](offline.md) | The cache and outbox, editing lock, sheet states, review and privacy |
| [security](security.md) | Authorization, risks, sessions and tokens, request budgets and headers |
| [glossary](glossary.md) | User-facing and internal terms; draft for owner approval |
| [decisions](decisions/README.md) | One record per owner decision and the open questions |
| [parity-inventory](parity-inventory.md) | Every route and test of the current app and the proof that replaces it (generated) |

Status: written for owner review (P0.3). The glossary needs owner approval.

## Ledger

Every heading of `design_v2.md` and where its content is now, or the decision
that replaces it. `npm test` fails when a design heading is missing here or a
link in `spec/` is broken.

| Design section | Where it is now |
|---|---|
| Generic TTRPG Platform (Revised) | [product 1](product.md#1-workspaces); the document table is replaced by [W9](decisions/W09-spec-documentation.md) |
| 1. Executive summary | [product 1](product.md#1-workspaces), [product 2](product.md#2-scope-limits) |
| 2. Positioning and differentiation | [product 2](product.md#2-scope-limits) |
| 3. Users, roles, and tenancy | [product 3](product.md#3-users-roles-and-tenancy) |
| 4. Product structure and navigation | [product 4](product.md#4-screens-and-navigation) |
| 4.1 Shared interaction principles | [product 4.1](product.md#41-interaction-principles) |
| 4.2 Multi-device GM play | [product 4.2](product.md#42-several-gm-devices-at-once); polling replaced by [W4](decisions/W04-change-events.md) |
| 5. Core user journeys | [product 5](product.md#5-core-journeys) |
| 5.1 Start a campaign from a template | [product 5.1](product.md#51-start-a-campaign-from-a-template) |
| 5.2 Create and publish a custom system | [product 5.2](product.md#52-create-and-publish-a-custom-system) |
| 5.4 Create adventure-specific items | [product 5.4](product.md#54-adventure-specific-items), [domain 8.9](domain.md#89-adventure-items); delivery notes dropped by [W9](decisions/W09-spec-documentation.md) |
| 5.3 Join and play | [product 5.3](product.md#53-join-and-play) |
| 6. System Creator specification | [domain 1](domain.md#1-systems-and-versions) to [domain 7](domain.md#7-extensions), [rules-language](rules-language.md) |
| 6.1 System definition model | [domain 1](domain.md#1-systems-and-versions) |
| 6.2 Supported field types | [domain 2](domain.md#2-field-types) |
| 6.3 The sheet | [domain 3](domain.md#3-the-sheet) |
| 6.4 Rules and expression engine | [rules-language](rules-language.md) 2 to 8; stage and acceptance notes dropped by [W9](decisions/W09-spec-documentation.md) |
| 6.5 Draft, validation, and publishing | [domain 4](domain.md#4-drafts-validation-and-publishing) |
| 6.6 Templates | [domain 5](domain.md#5-templates-and-reference-systems) |
| 6.7 Pinned rules and non-breaking version upgrades (owner decision 2026-11-07) | [domain 6](domain.md#6-pinned-rules-and-composition-changes) |
| 6.8 System extensions (owner-approved 2026-11-07) | [domain 7](domain.md#7-extensions); its tables are replaced by [W6](decisions/W06-shared-kernel-tables.md) |
| 7. Campaign and play specification | [domain 8](domain.md#8-campaigns-and-play) |
| 7.1 Campaign workspace | [domain 8.1](domain.md#81-campaign), [domain 8.2](domain.md#82-session-board) |
| 7.2 GM session board | [domain 8.2](domain.md#82-session-board); refresh intervals replaced by [W4](decisions/W04-change-events.md) |
| 7.3 Content model and visibility | [domain 8.3](domain.md#83-content-and-visibility) |
| 7.4 Characters | [domain 8.4](domain.md#84-characters) |
| 7.5 Dice and activity | [domain 8.6](domain.md#86-rolls-and-activity); the activity refresh is replaced by [W4](decisions/W04-change-events.md) |
| 7.6 Content types (narrowed) | [domain 8.3](domain.md#83-content-and-visibility) |
| 7.7 Simple scenes and player display | [domain 8.7](domain.md#87-scenes-and-the-player-display), [api 5](api.md#5-real-time); delivery status dropped by [W9](decisions/W09-spec-documentation.md) |
| 7.8 Image attachments (2026-11-03) | [domain 8.8](domain.md#88-images); per-kind release rules replaced by [W6](decisions/W06-shared-kernel-tables.md), quotas by [W17](decisions/W17-asset-quota-and-sweep.md) |
| 8. Offline (MVP-critical) | [offline](offline.md); the saved copy and newest view are replaced by [W7](decisions/W07-cache-and-outbox.md) |
| 9. Authorization model | [security 1](security.md#1-authorization) |
| 9.1 Required authorization tests | [security 1.2](security.md#12-required-tests) |
| 10. UX and responsive design | [product 6](product.md#6-layout-and-accessibility) |
| 10.1 Breakpoints and layout behavior | [product 6.1](product.md#61-widths) |
| 10.2 Player mobile sheet | [product 4](product.md#4-screens-and-navigation), [product 6.2](product.md#62-player-sheet), [offline 4](offline.md#4-what-the-sheet-shows) |
| 10.3 GM mobile session view | [product 6.3](product.md#63-gm-session-view) |
| 10.4 Accessibility and localization | [product 6.4](product.md#64-accessibility-and-localization) |
| 10.5 Visual design, components, and flexible themes | [product 6.5](product.md#65-visual-design-and-themes); adopting it in the current React app is replaced by [W1](decisions/W01-parallel-rewrite.md) |
| 11. Technical architecture | [api 9](api.md#9-operations), [product 2](product.md#2-scope-limits); the module table is replaced by [W1](decisions/W01-parallel-rewrite.md) |
| 11.1 Deep-module rules | Replaced by [W1](decisions/W01-parallel-rewrite.md) (rewrite plan Sections 5.1 to 5.3) |
| 11.2 I1 Modules and seams | Replaced by [W1](decisions/W01-parallel-rewrite.md) |
| 11.3 Module Interfaces | Replaced by [W1](decisions/W01-parallel-rewrite.md); the evaluation intents are in [api 3](api.md#3-commands) |
| 11.4 Interface invariants and errors | [api 2](api.md#2-errors), [api 3](api.md#3-commands) |
| 11.5 Request and transaction paths | [api 3](api.md#3-commands), [api 6](api.md#6-authoritative-dice), [api 7](api.md#7-package-cache); polling replaced by [W4](decisions/W04-change-events.md) |
| 11.6 I1 source layout | Replaced by [W1](decisions/W01-parallel-rewrite.md) (rewrite plan Section 5.2) |
| 12. Data design | [api 8](api.md#8-storage); the table list is replaced by [W6](decisions/W06-shared-kernel-tables.md) |
| 12.1 JSON document placement | [api 8](api.md#8-storage), changed by [W14](decisions/W14-rules-registries.md) |
| 12.2 Concurrency and revisions | [api 3](api.md#3-commands) |
| 12.3 Retention and recovery | [api 8](api.md#8-storage) |
| 12.4 Development database policy (2026-10-27) | [api 8](api.md#8-storage), [product 10](product.md#10-release-policy) |
| 12.5 Connection pool, timeouts and transactions (issue #103) | [api 8](api.md#8-storage), [api 9](api.md#9-operations) |
| 13. HTTP interface and real-time contract | [api 1](api.md#1-one-api); the route table is replaced by the generated OpenAPI document ([W3](decisions/W03-one-api.md)) |
| 13.1 Idempotency | [api 3](api.md#3-commands); key scope and windows changed by [W15](decisions/W15-idempotency-keys-per-user.md) and [W16](decisions/W16-receipt-lifetime.md) |
| 13.2 Approved pre-upgrade remediation contracts (2026-09-12) | [domain 8.3](domain.md#83-content-and-visibility), [domain 8.4](domain.md#84-characters), [offline 7](offline.md#7-privacy), [api 1](api.md#1-one-api) |
| 13.3 Public API v1 (2026-11-07) | [api 1](api.md#1-one-api), [security 3](security.md#3-sign-in-sessions-and-tokens); the separate contract is replaced by [W3](decisions/W03-one-api.md) |
| 14. Security, privacy, and abuse prevention | [security 2](security.md#2-risks-and-controls) to [security 5](security.md#5-headers); the shared budget is replaced by [W5](decisions/W05-rate-limits.md) |
| 14.1 Privacy defaults | [security 1.1](security.md#11-privacy-defaults) |
| 15. Non-functional requirements | [product 7](product.md#7-quality-targets) |
| 16. Testing and quality strategy | [product 8](product.md#8-verification) |
| 16.1 Automated tests | [product 8](product.md#8-verification) |
| 16.2 Reference systems | [domain 5](domain.md#5-templates-and-reference-systems), [product 8](product.md#8-verification) |
| 17. Delivery plan | Replaced by [W1](decisions/W01-parallel-rewrite.md) (rewrite phases P0 to P7) |
| 17.0 Release status and application-version policy | [product 10](product.md#10-release-policy) |
| 17.1 Increment definition of done | [product 9](product.md#9-definition-of-done) |
| 17.2 Increment sequence | Replaced by [W1](decisions/W01-parallel-rewrite.md) |
| 17.3 I1 - System backend and rules runtime | Replaced by [W1](decisions/W01-parallel-rewrite.md); behaviour in [domain 4](domain.md#4-drafts-validation-and-publishing) and [api](api.md) |
| 17.4 I2 - System Builder frontend | Replaced by [W1](decisions/W01-parallel-rewrite.md); behaviour in [product 4](product.md#4-screens-and-navigation) and [domain 3](domain.md#3-the-sheet) |
| 17.5 I3 - Character backend | Replaced by [W1](decisions/W01-parallel-rewrite.md); behaviour in [domain 8.4](domain.md#84-characters) |
| 17.6 I4 - Character Sheet frontend | Replaced by [W1](decisions/W01-parallel-rewrite.md); behaviour in [product 6.2](product.md#62-player-sheet) and [offline](offline.md) |
| 17.6a I4a - GUI integration | Replaced by [W1](decisions/W01-parallel-rewrite.md); behaviour in [product 6.5](product.md#65-visual-design-and-themes) |
| 17.7 I5 - Standalone Player app | Replaced by [W1](decisions/W01-parallel-rewrite.md); behaviour in [product 4](product.md#4-screens-and-navigation) |
| 17.8 I6 - Campaign backend and Player integration | [domain 8.4](domain.md#84-characters), [domain 8.5](domain.md#85-invitations-and-membership); status replaced by [W1](decisions/W01-parallel-rewrite.md) |
| 17.9 I7 - GM app | Replaced by [W1](decisions/W01-parallel-rewrite.md); behaviour in [product 4](product.md#4-screens-and-navigation) and [domain 8.2](domain.md#82-session-board) |
| 17.9a I7b - Simple scenes and restricted player display | [domain 8.7](domain.md#87-scenes-and-the-player-display); status replaced by [W1](decisions/W01-parallel-rewrite.md) |
| 17.9b Adventure-specific custom entries (follow-up plan) | [domain 8.9](domain.md#89-adventure-items); status replaced by [W1](decisions/W01-parallel-rewrite.md) |
| 17.9c Planned system themes and image uploads (2026-11-03) | [product 6.5](product.md#65-visual-design-and-themes), [domain 8.8](domain.md#88-images); status replaced by [W1](decisions/W01-parallel-rewrite.md) |
| 17.10 MVP acceptance criteria | [product 11](product.md#11-release-gates) |
| 18. Open decisions and next actions | [decisions](decisions/README.md) |
| 18.1 Open decisions | [decisions](decisions/README.md#open) |
| 18.2 Immediate next actions | Replaced by [W1](decisions/W01-parallel-rewrite.md) and [W9](decisions/W09-spec-documentation.md); the history stays in git |
| Appendix A. System package outline | [rules-language 1](rules-language.md#1-package-outline) |
| Appendix B. Terminology | [glossary 2](glossary.md#2-internal-terms) |
| Railway deployment configuration (2026-09-19) | Test sign-in in [security 3](security.md#3-sign-in-sessions-and-tokens); deployment replaced by [W1](decisions/W01-parallel-rewrite.md) (settled in P7) |
