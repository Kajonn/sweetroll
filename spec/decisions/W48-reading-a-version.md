# W48 A version of one's own system can be read as a document

Status: Settled on 2026-12-30 while building P6.8. The owner can change it.

## Decision

`GET /system-versions/{versionId}` answers with a published version of one of the
caller's own systems: its number, notes and state, and the document that it was
made from. A withdrawn version can be read too, since extensions can still be made
for it. For someone else's system, and for a version of an extension, the answer is
404.

## Why

An extension is made for one version of a system. While someone edits it, the
builder shows the attributes, tables, dice and places of that version by their
names, and keeps the extension's names apart from those of the system. The current
app takes all of this from the export, which carries every picture of the system
as well: up to 5 MiB to show some names.

## Consequences

- A version never changes, so the browser reads each one once.
- An extension of a system that belongs to someone else can be made with the API,
  but not be edited in the builder. The current app has the same limit, because an
  export is for the owner alone.
