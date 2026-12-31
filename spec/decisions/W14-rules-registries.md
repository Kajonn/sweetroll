# W14 Rules-owned documents and registries

Status: Taken on 2026-12-15. The owner's instruction "Write a plan for this on a branch and start implementation" took the rewrite plan's recommendation.

## Decision

The rules package owns versioned documents for character state, roll results
and the character view. Field types, expression functions, action kinds and
dice-pool reducers are registries, so a new rules capability needs no database,
server or API change.

## Consequences

Changes design Section 12.1: JSONB also holds the rules-owned result
documents. See [rules-language](../rules-language.md#1-package-outline).
