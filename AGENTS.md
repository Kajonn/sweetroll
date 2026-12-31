# AGENTS.md

Sweetroll is an app for tabletop role-playing games: a creator of rules and
sheets, characters on a phone, and campaigns with scenes, dice and notes.

[README.md](README.md) says where everything is and how to run and test it.
[spec/](spec/README.md) says what the app does, and is the source for every change.

## Rules

- **Follow the spec. Do not increase the scope without asking the owner.** A
  change of what the app does changes the spec in the same commit, and a choice
  that somebody could question gets a record in `spec/decisions/`.
- **Words** on the screen come from the [glossary](spec/glossary.md). The owner
  approved it, and the wireframes in `apps/web/src/design/wireframes/`: ask before
  you change either.
- **Not released.** Until the first tag `v*.*.*` there is no data to keep: edit
  `apps/server/schema/schema.sql` in place, write no migrations and no code for
  older versions, and clear the databases of the app when that is needed. From
  that tag on, [product 10](spec/product.md#10-release-policy) applies.
- **Published versions of a system never change.** A character or a campaign gets
  another version only when a person asks for it.
- **No third-party game text** in this repository. The test systems are original;
  the fifth-edition system lives in
  [Kajonn/sweetroll-dnd5e](https://github.com/Kajonn/sweetroll-dnd5e) and is
  published over the API.
- **Screens follow a stream of changes.** Do not poll.
- Automated tests are not a check by a person: touch that a browser imitates is
  not a phone, and a picture that a test keeps is not an approval.

## Code

- A source file has at most 500 lines and a test file 1,000 (`npm run budgets`).
- Comments say why, in the present tense. No numbers of plans or tasks in code.
- `import type` for types: Node removes types when it runs a file.
- Every route is a contract in `packages/contracts`; run `npm run openapi` after a
  change of one.
- Every campaign route has a row in `apps/server/src/http/campaign-access.test.ts`,
  which says who may call it.
- What everybody downloads first has a budget: `npm run bundle -w @sweetroll/web`.
- Versions of packages and of workflow actions are exact.

## Before a pull request

```sh
npm run check                                              # format, lint, types, budgets, tests
npm run test:scenarios                                     # whole sessions over the API
npm run build -w @sweetroll/web && npm run bundle -w @sweetroll/web
npm run test:browser -w @sweetroll/web -- --trace off      # components and journeys at three widths
```

A picture that a test keeps is made with the browser that CI uses; another
version draws letters a little differently. When one changes on purpose, look at
the new one before you keep it.

[docs/operations.md](docs/operations.md) says how the app is deployed, watched and
restored.
