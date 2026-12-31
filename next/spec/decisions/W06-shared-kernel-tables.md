# W6 Shared kernel tables

Status: Taken on 2026-12-15. The owner's instruction "Write a plan for this on a branch and start implementation" took the rewrite plan's recommendation.

## Decision

One `command_receipts`, `audit_log`, `activity` and `assets` with `asset_refs`
table serve every feature. Audit records keep their scope as values, so they
survive the deletion of a system.

## Consequences

Replaces the table list of design Section 12, the per-kind receipt, audit,
activity and image tables, the four extension tables and the per-kind image
release rules of Section 7.8. See [api](../api.md#8-storage).
