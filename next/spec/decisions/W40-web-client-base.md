# W40 What the web client is built on

Status: Settled on 2026-12-30 with measurements while building P6.1 and P6.2. The owner asked to be consulted only where there is no certain recommendation; the owner can change it.

## Decision

- React 19, Vite, TanStack Query and `wouter` as the router. Dialogs and menus
  are the browser's own `<dialog>` and popover. Styles are CSS modules that use
  only semantic tokens.
- The client's types come from `packages/contracts`. It imports types only, never
  a schema.
- Texts live next to their feature as typed messages with plural forms. English
  is built in; another language is one more file that loads when it is chosen.
- Every design component has stories. A script opens each story at 360, 768 and
  1280 px, in light and dark, and fails on content that is wider than its place,
  words broken in the middle, targets below 44 px, axe findings and console
  errors.
- Browser journeys run against the rewrite's own server, which serves the built
  client, with a database of its own (choice C9 of the P6 plan).
- CI fails when the first screen, or any route, loads more JavaScript than its
  budget.

## Why

Sizes with gzip, of the first screen's budget of 120 KB: React 69 KB, TanStack
Query 10 KB, `wouter` 2 KB. TanStack Router would add 28 KB and a dialog library
15 KB for things the browser does itself.

The current app's layout faults (finding U2 of the rewrite plan) reached people
because no test looked for them. The first runs of these checks found six in the
new components, among them list rows that were 8 px too wide on a phone and a
menu that opened outside the screen.

## Consequences

A component without a story is not checked, so a new component comes with one. A
contract type that reaches a file which uses Node.js is accepted by the type
check; the lint rules of `apps/web` keep Node.js out of the client itself.
