# W27 Keep the `/api/v1` shapes of the campaign routes

Status: Settled on 2026-12-30 as recommended in the P4 plan (G1, G5). The owner asked to be consulted only where there is no certain recommendation; the owner can change it.

## Decision

The routes for campaigns, members, invitations, content, templates, proposals and
campaign images keep their paths, inputs and results. Error codes follow
[W20](W20-error-codes.md).

Campaign settings are not offered, as in the current app: rolls are shown to the
campaign unless the roller narrows them, and a player may have any number of
characters.

## Consequences

Scripts for campaigns work on both apps. The names of revisions stay as they are
(`expectedCampaignRevision`, `expectedContentRevision` and so on), although
characters and systems use `expectedRevision`.

The separate limit of 60 invitation reviews a minute is gone. A review counts as
a write ([W19](W19-request-budget-numbers.md)), and a token has 256 random bits,
so nobody can find one by trying.

The API document says more in three places, while the answers stay the same. The
export describes what a binding of a roll is; the
limits on the tags of a note, which both apps keep, are part of the contract; and
the ID in a list of entry templates may be a UUID, which is what both apps give
for a template of the campaign.

GMs can list and download the pictures of an archived campaign. The current app
hides them, although an archived campaign otherwise stays readable.
