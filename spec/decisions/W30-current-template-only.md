# W30 A campaign template keeps only its current content

Status: Settled on 2026-12-30 as recommended in the P4 plan (G4). The owner asked to be consulted only where there is no certain recommendation; the owner can change it.

## Decision

A template stores its current content and art with a content number that grows on
every change of them. Earlier contents are not kept.

## Consequences

A copy on a sheet carries its own snapshot with the template's ID and content
number, so nothing needs an earlier content. The current app keeps them in a
table that no route reads. The audit log still says who changed a template and
when.
