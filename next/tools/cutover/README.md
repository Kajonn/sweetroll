# The cutover

`run.sh` turns this repository into the one that has only the rewrite: `next/`
moves to the root, and the app that was there goes. Its history stays with the
tag `legacy-final`. It is a script, so that it can be tried after every change in
`next/`, and so that a reviewer reads one short patch instead of 2,200 files.

```sh
git switch -c <a new branch> origin/main   # after the rewrite is merged beside the app
next/tools/cutover/run.sh
npm run check && npm run test:scenarios    # and the rest of AGENTS.md
git commit
```

It does this, in this order:

1. Removes what is not in the list `stays`.
2. Moves `next/` to the root, the scenarios to `scenarios/`, the design to
   `docs/archive/` and the deploy script to `tools/deploy/`. The workflow of the
   rewrite becomes `ci.yml`, whose runs the deployment looks for.
3. Points imports and links at the new places. A link to a file that is gone
   goes to the tag.
4. Applies `by-hand.patch`: `AGENTS.md`, `README.md`, the workflows, the texts of
   the spec about two apps, and the scenarios and tools that knew both.

When the patch does not fit any more, make it again:

```sh
next/tools/cutover/run.sh --before-patch && git commit -m "before the patch"
# change what is to be changed, and keep the old patch at hand
git add -A && git diff --cached --no-renames --binary HEAD > by-hand.patch
```
