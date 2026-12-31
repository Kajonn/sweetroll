# Running Sweetroll

One container image serves the web client and the API. Next to it run
PostgreSQL 17 and a ClamAV daemon, and pictures are kept on a volume.

## 1. Settings

| Variable | Value |
|---|---|
| `DATABASE_URL` | The address of the database, on a private network. |
| `AUTHORITATIVE_ROLL_SECRET` | 32 random bytes or more. It stays the same for good. |
| `SWEETROLL_CLAMD_HOST`, `SWEETROLL_CLAMD_PORT` | Where the scanner listens. The port is 3310 unless it is set. Without a scanner, uploads are refused. |
| `METRICS_TOKEN` | 32 characters or more. Without it there are no metrics. |
| `TRUSTED_PROXY_CIDRS` | The addresses of the proxies in front of the server. Without it, limits for each address count everybody behind a proxy as one. |
| `SWEETROLL_PHYSICAL_DICE` | `true` offers dice that fall on the screen. |
| `SWEETROLL_TEST_AUTH` | `true` on an acceptance site only: anyone can sign in as anyone. In production it is not set, and until there is a real sign-in nobody can sign in there. |
| `SWEETROLL_PERSONAL_TOKENS` | `true` offers API tokens in production. |
| `ALLOWED_ORIGINS` | Only when pages of another address call the API. |
| `LOG_LEVEL` | `info` unless it is set. |
| `DATABASE_ADMIN_URL`, `DATABASE_RUNTIME_ROLE` | For the initializer, when the server uses a role that does not own the tables. |

The image sets `NODE_ENV`, `SWEETROLL_MEDIA_DIR` and `SWEETROLL_WEB_DIR`. The
limits of the database connections, how long someone stays signed in and how
often old records are removed have settings too; `apps/server/src/platform/config.ts`
lists all of them with what they are otherwise. A server that misses a setting
stops and names it.

Make a secret on your own machine, and put it in no file:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

## 2. On Railway

`railway.json` holds how the image is built, initialized, started and checked.
What it cannot hold is set up once, for each of the two environments,
`acceptance` and `production`:

1. An app service from this repository, PostgreSQL 17 in the same region, and
   `clamav/clamav:1.4` with a volume at `/var/lib/clamav`. Only the app has a
   public address.
2. A volume for the app at `/app/data/media`. Railway gives it to root, so
   `RAILWAY_RUN_UID` is `0`; the image gives the folder to its own user and
   then runs as that one.
3. The settings above. `DATABASE_URL` is a reference to the private address of
   the database. `PORT` comes from Railway.
4. One replica, because a volume belongs to one.

The database initializer runs before every deployment, and stops it when it
fails. It makes the tables in an empty database and leaves one that has them as
it is. Until the first release, a changed `apps/server/schema/schema.sql` needs
a new database.

GitHub deploys. The environments `acceptance` and `production` of the repository
have the secret `RAILWAY_TOKEN`, made for that Railway environment, and the
variables `RAILWAY_PROJECT_ID`, `RAILWAY_ENVIRONMENT_ID`, `RAILWAY_SERVICE_ID`
and `RAILWAY_APP_URL`:

| Workflow | What it does |
|---|---|
| **Deploy PR to acceptance** | Puts a pull request that passed CI on the acceptance site, tests it there, leaves it for up to 30 minutes, and puts `main` back. |
| **Deploy verified main to Railway** | Puts `main` on acceptance after it passed CI, when the variable `RAILWAY_ACCEPTANCE_AUTODEPLOY` is `true`. Production is deployed by hand, with the full ID of a commit. |

## 3. Watching it

- `GET /health/live` answers as long as the server runs. `GET /health/ready`
  answers 503 when the database cannot be reached or has no tables.
- `GET /metrics` gives Prometheus the number and the duration of requests, by
  route and status. `ops/prometheus/` has an example of a configuration and the
  alerts, which follow the targets in [product](../spec/product.md).
- The log is one JSON object for each line. Every answer has its ID in
  `x-request-id`, and every line about that request has it as `reqId`:

```sh
jq -c 'select(.reqId == "<the ID>")' server.log
jq -c 'select(.msg == "request completed" and .res.statusCode >= 500)' server.log
```

Quote the ID, the route and the status in a ticket, not the line: it has the
address of whoever asked.

## 4. Backups

A backup is the database and the pictures together. `ops/backup.sh` makes one in
a new folder, and `ops/restore.sh` puts it into an empty database and an empty
folder; it stops when they are not empty. Both need the tools of the database's
version, which its image has:

```sh
docker run --rm --network host \
  -v "$PWD/ops:/ops:ro" -v sweetroll-pictures:/pictures -v /backups:/backups \
  -e DATABASE_URL -e SWEETROLL_MEDIA_DIR=/pictures \
  postgres:17-alpine sh /ops/backup.sh "/backups/$(date -u +%Y-%m-%dT%H:%MZ)"
```

Nothing may be lost that is older than 15 minutes, and the site has to be back
within 4 hours. A backup every 10 minutes meets the first. In a crontab, with
the command above as `sweetroll-backup`, and a day of backups kept:

```
*/10 * * * * sweetroll-backup && /opt/sweetroll/ops/prune-backups.sh /backups 144
```

To go back to one: make a new database and a new volume, run `ops/restore.sh`,
run the database initializer, start a server on them with the same
`AUTHORITATIVE_ROLL_SECRET`, look at a character with a picture, and only then
move the address to it. CI does this with every change to the image
(`tools/image/check.ts`).

Railway can copy its volumes every day at most, which is not enough alone. It
has to be decided before production opens where the backups of that site go.

## 5. When something is wrong

| What shows | Look at | Do |
|---|---|---|
| **The server does not answer** (`SweetrollIsDown`) | The log of the last deployment. A missing setting is named in its last line. | Deploy the last commit that worked. |
| **`/health/ready` answers 503** | Whether PostgreSQL runs and has connections left. | Start the database again. The server connects by itself, and needs no restart. If the data is damaged, restore a backup into a new database. |
| **Requests fail** (`SweetrollFails`) | The lines with a status of 500 or more, and which route they have in common. | If one route fails since a deployment, deploy the commit before it. |
| **It is slow** (`SweetrollIsSlow`, `SweetrollRollsAreSlow`) | `responseTime` in the log by route, then the slowest statements of the database. | Compare with `tools/load/` on the same commit. If it is as fast as before there, the machine or the database is too small. |
| **Pictures are not taken** | 503 when uploading: the scanner does not answer, or still reads its signatures. Other failures: whether the volume is full. | Start the scanner again; it needs a few minutes and 3 GB of memory. Make the volume larger. Never delete files in it by hand: the server removes what nothing uses. |

Afterwards, write down what happened, when it was noticed, what helped and what
keeps it from happening again.
