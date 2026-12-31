# W41 One record per character, and estimates of what a person changes

Status: Taken on 2026-12-30, from choices C3 to C5 of the
[P6 plan](../../../docs/superpowers/plans/2026-12-30-rewrite-p6-web.md).
Refines [W7](W07-cache-and-outbox.md).

## Decision

Each account has its own IndexedDB database, which signing out deletes. A
character is one record in it: the last answer of the server and the commands
that this answer does not contain yet. Every change of the record is a pure
function that runs in one transaction.

A command is stored before it is sent, and gets its expected revision when it is
first sent. It leaves the record when a read contains its effect. A refusal
stops the queue until a person decides.

The client estimates fields, resources and entries with
`@sweetroll/rules/estimate`, which shares its arithmetic with the engine. It
does not run the engine.

## Alternatives

- **Separate stores for reads and commands.** The usual shape, but every rule
  about them ("drop a command that this read contains") would then span two
  stores, and a crash between two writes would show an effect twice or not at all.
- **The whole engine in the client.** It would also estimate computed values,
  for more than the 120 KB that the first screen may load, and for the time
  between a tap and the next read.
- **Merging small changes, or sending past a refusal.** Fewer requests, but the
  activity log would no longer show what a person did, and later changes were
  made on a state that did not come about.

## Consequences

- A tap shows at once and is sent as soon as it is stored. Computed values follow
  one read later.
- The record is rewritten as a whole with each command. It holds one sheet, a
  few tens of kilobytes.
- Another tab never sees half of a change, and a tab that takes over the editing
  lock goes on where the other one stopped, with the same keys.
