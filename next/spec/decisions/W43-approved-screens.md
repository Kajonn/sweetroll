# W43 The approved screens and words

Status: Approved by the owner on 2026-12-30 ("I approve"), as recommended. Closes
P0.5 (wireframes) and P0.6 (terms) of the
[rewrite plan](../../../docs/superpowers/plans/2026-12-02-clean-slate-rewrite.md).

## Decision

1. Four places: Characters, Campaigns, Systems, Account. The app opens where the
   person was last. Activity moves into Characters.
2. The character sheet has Play and Manage.
3. The result of a roll stays docked at the bottom of a phone.
4. A GM's campaign opens on Session; everything else is under Prepare.
5. The system builder has Basics, Attributes, Dice, Items, Sheet and Advanced,
   with a live phone preview.
6. The words of the [glossary](../glossary.md), among them Starter system, Item,
   GM, Notes, Reveal and Hide, Delete and Recover, Only you, Everyone in the
   campaign.

The wireframes are the stories in `apps/web/src/design/wireframes/`. A finished
screen replaces its wireframe.

## Consequences

- The wireframe of the sheet without a connection says that rolls need one. The
  current app queues them. The rewrite starts rolls, pushes and draws only with a
  connection, and keeps what was started until it is answered
  ([offline](../offline.md#6-what-is-stored-offline)).
