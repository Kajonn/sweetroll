# Rewrite P7: cutover

**Status: in progress.** Written on owner instruction 2026-12-30 ("Continue with
the whole plan until you reach a point where my input is required"). Section 4
lists what only the owner can do.

Parent plan: [clean-slate rewrite](2026-12-02-clean-slate-rewrite.md), phase P7.
Previous phase: [P6 web client](2026-12-30-rewrite-p6-web.md).

## 1. What this phase delivers

The rewrite takes the place of the current app: in the repository, on the
acceptance site and in production. The current app stays deployable until then,
and stays in the history under the tag `legacy-final`.

There is no release tag and all data is test data, so nothing is migrated: the
databases and the picture volumes start empty.

## 2. Choices

Settled as recommended. The owner can change any of them.

| ID | Choice | Why |
|---|---|---|
| K1 | **Two pull requests.** #130 brings `next/` in beside the current app and changes nothing that runs. A second one moves `next/` to the root and deletes the current app. | The first is safe to merge at any time. The second is one step to review, to deploy and to take back. |
| K2 | **The same Railway services, new databases.** The root `Dockerfile` and `railway.json` become those of the rewrite. | No new services, domains or tokens. Going back is a deployment of `legacy-final` with a fresh database. |
| K3 | **What can be proved without the hosted site is proved in CI**, on the real container image with a real virus scanner and `NODE_ENV=production`. The hosted run repeats the same journeys against the site's address. | Most faults of a deployment (a missing file, a wrong right, a refused cookie) show in the image already. |
| K4 | **Production stays locked** as it is today until real sign-in exists. OD-05 does not hold up the cutover. | The cutover changes the app, not who can use it. |
| K5 | **Real sign-in comes after the cutover**, as a plan of its own on the rewrite's identity module. It takes the choices of PR #32 (Google first, email links later) that the owner has not decided yet. | It is a feature that the current app does not have. |
| K6 | **Open pull requests.** #55 is closed: OD-08 decides which open-licence systems ship, and until then such a system lives in a repository of its own, as the fifth-edition one does. #83 is merged before the cutover as a record. #32 is closed in favour of the plan of K5. #128 and the version bumps are for the current app and are closed when it goes; the rewrite has its own versions. | They change code that will be gone. |
| K7 | **The acceptance workflow knows both apps already in #130.** It runs from `main`, so it has to be there before the second pull request can be tried on the acceptance site. For the current app it does what it did. | Found while preparing P7.7. |

## 3. Tasks

| Task | Work | Done when |
|---|---|---|
| **P7.1 Image** | A container image of the rewrite: server, built client, database initializer. The process does not run as root, also with a volume that belongs to root. CI builds it and starts it as in production. | The image answers `/health/ready`, serves the client, keeps a picture over a restart, and refuses to start without its settings. |
| **P7.2 Journeys against any address** | The browser journeys that the `hosted/*` rows of the inventory stand for: signing in and out, a picture through the real scanner, offline play and review, a device that changes hands, the display, shared dice. They take the address from the environment. | Green in CI against the image; the rows of the inventory are proved. |
| **P7.3 Operations** | Metrics, alerts, backup and restore, and the runbook, checked against the rewrite. | A backup of the image's database and pictures is restored and read. Every metric that an alert names exists. |
| **P7.4 The fifth-edition system** | Its publish script runs against the image. | It publishes and makes its character without a change, or the change that it needs is known. |
| **P7.5 Comparison** | Speed, load and size next to the baseline of P0. | A record with all numbers of the parent plan's Section 2.1. |
| **P7.6 The second pull request** | `next/` moves to the root; the current app, its workflows and its documents go; `spec/` takes the place of `design_v2.md`; `AGENTS.md`, `README.md` and Dependabot are written for the new layout. | CI is green on the new layout, and nothing refers to a file that is gone. |
| **P7.7 Acceptance site** | Deployed from the second pull request to a fresh database. The hosted journeys run there, and the speed is measured there. | Green at the site's address. |
| **P7.8 Playtest** | One GM and three players play a session with the rewrite. Time from the invitation link to the first roll; whether the GM runs the session from one screen. | The problems are ranked, and none of them stops a session. |
| **P7.9 Switch** | Tag `legacy-final`, merge, reset production, deploy. | Production serves the rewrite, locked, with its own checks green. |

## 4. What only the owner can do

| What | Needed for |
|---|---|
| Say yes to merging #130 | The second pull request |
| Give the acceptance site a new, empty database, and start **Deploy PR to acceptance** with `new_database` | P7.7 |
| Find three players and an evening | P7.8 |
| Say yes to tagging, merging the second pull request, and resetting and deploying production | P7.9 |
| Choose the sign-in providers (OD-05) and create their accounts | Opening production, after the cutover |

### The acceptance site, step by step

After #130 is merged and the second pull request is open and green:

1. In the repository's variables, set `RAILWAY_ACCEPTANCE_AUTODEPLOY` to `false`.
   Otherwise the next merge puts the current app on the new database.
2. In the PostgreSQL of the environment `acceptance`, run
   `CREATE DATABASE sweetroll_next;`. The old database stays as it is.
3. In the settings of the app there, give `DATABASE_URL` that name at its end, and
   see that `SWEETROLL_PHYSICAL_DICE` is `true`. Every other setting keeps its
   name and its value. The volume of the pictures can stay.
4. Start **Deploy PR to acceptance** with the number of the pull request and
   `new_database`. It deploys, signs in and out, and then uses the app for a few
   minutes as people do. The pull request stays there for the playtest.

To go back: the old `DATABASE_URL`, and **Deploy verified main to Railway**.

## 5. Risks

| Risk | Answer |
|---|---|
| The rewrite fails on the hosted site in a way that the image did not show | It is deployed to acceptance from the pull request first; production follows only after the journeys and the playtest. |
| Something is deleted that is still needed | The second pull request lists what goes and why; everything stays under `legacy-final`. |
| Browsers keep the old app's offline shell | Tried with both apps at one address: the old worker asks the network first, so people see the rewrite at once. The new worker takes over when the last tab is closed, and removes the caches of the old one. The old app's database stays in that browser until its site data is cleared; it holds test data only. |

## 6. Progress

| Task | State |
|---|---|
| P7.1 Image | Done. `next/Dockerfile` (326 MB, runs as `node`), `next/railway.json`, and `tools/image/check.ts`, which starts the image as an acceptance site: production settings, PostgreSQL, a real ClamAV. CI does the same in the job `image`. |
| P7.2 Journeys against any address | Done. `SWEETROLL_APP_URL` names the server. Every browser test of the app runs against the image behind HTTPS, with two more for what only a deployment shows (`tests/deployed`): every file with the right content, and the scanner refusing a file. All 13 `hosted/*` rows are proved. The current app also tests text of twice the size; the rewrite now does too, and four places were too narrow for it. |
| P7.3 Operations | Done. `next/docs/operations.md` takes the place of six documents. `next/ops/` has scripts that back up, restore and prune, and the alerts. The image check makes a backup, restores it and starts a server on it; a test checks that every metric and route that an alert names exists. |
| P7.4 The fifth-edition system | Done. Its publish script ran unchanged against the image, in 2 seconds. Its sheet opens in the client without a fault. It was very long, because each number and each roll had a line of its own: a number and the one roll after it now share a line. |
| P7.5 Comparison | Done. Every target of the parent plan is met ([record](../../acceptance/rewrite-p7-2026-12-31.md)). |
| P7.6 The second pull request | Ready to be made. [`next/tools/cutover/run.sh`](https://github.com/Kajonn/sweetroll/blob/legacy-final/next/tools/cutover/README.md) makes it from whatever `next/` is at that time, so it can be tried again after every fix; what a person has to read is one patch of 54 files. The result was checked here: format, lint, types, budgets, 1,662 tests, the scenarios on a server of their own, the client's budget, every browser test and the image. No link in any document leads to a file that is gone. Two documents would have been lost and are now in `next/`: the grammar of the rules language (`spec/grammar.md`) and the guide for programs that use the API (`docs/api/`), whose two examples run against the image in CI. |
| P7.7–P7.9 | Wait for the owner. The hosted journeys that the acceptance workflow runs were tried against the image from a single address, as they come from there: 65 passed in 3.4 minutes, and none met a limit. |
