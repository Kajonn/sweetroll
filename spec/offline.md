# Offline

Groups play at tables with unreliable connections, so offline reading and
queued writes are part of the MVP. The client keeps a server cache and an
outbox, and nothing else (decision [W7](decisions/W07-cache-and-outbox.md)).

## 1. Guarantees

- A phone sheet and its last known values render without a connection.
- Writes made offline are queued and sent on reconnect with their idempotency
  key, so a retry never spends a resource or rolls twice.
- When two people change the same thing, the second is asked, through the
  revision check; nothing is silently overwritten.
- Only one tab per browser edits a character.
- When access is revoked, the next read purges the cached copy and hides the
  sheet.
- Acknowledged state is never lost, and the person can always see whether a
  change is saved, pending or needs review.

## 2. Model

1. **Server cache.** Authorized reads, persisted in IndexedDB, in one database
   for each account. It is the offline read path and the only copy of server
   state. Screens render from it first, then refresh. An older answer never
   replaces a newer one.
2. **Outbox.** The commands of a character wait in the same record as its cached
   sheet and are sent in order. A command gets its expected revision when it is
   first sent and keeps it, with its idempotency key, however often it is sent.
   A refusal because of a newer revision is read up on first: when nobody else
   touched what the command changes, it is sent again by itself with a new key
   (decision [W52](decisions/W52-when-a-change-asks.md)).
   Any other refusal stops the queue: the person sends the command again on the new
   state with a new key, or discards it, and the rest follows. An answered
   command stays in the record until a read contains it.
3. **View.** The cached server state with the commands of the outbox applied
   locally by the rules package, in order. Only what a person changes is
   estimated (fields, resources, entries); what the rules compute keeps its last
   known value until the next read (decision
   [W41](decisions/W41-one-record-per-character.md)).

Refresh happens on change events
([api](api.md#5-real-time)), on open, on reconnect, when the page becomes
visible, and when the outbox has been sent. The stream's `ready` event starts the
read, so opening a sheet reads it once; without a stream the read starts after a
second and repeats every 60 seconds. A page that has been hidden for 30 seconds
closes its stream.

## 3. Editing lock

- One tab per browser holds the editing lock (Web Locks) for a character and
  sends its outbox. Other tabs show the cached view read-only and follow the
  cache as it changes.
- A tab may edit only while it holds the lock and can write to local storage.
  The same check guards the controls and the commands, so a refused command is
  neither queued nor sent.
- A person who leaves a sheet right after a change leaves nothing behind: the
  tab sends what waits before it gives up the lock, as long as there is a
  connection. When the same tab opens the sheet again meanwhile, that one goes
  on with the rest.
- If local storage fails, the tab gives up the lock so another tab or browser
  profile can take over, and stays read-only until the person asks to edit
  again, which retries storage first. Storage availability is a state of its
  own: only that retry clears it, and no other error (offline, failed refresh,
  sign-in, conflict, review) replaces it.
- A signed-in, online person can still read a sheet that cannot be stored
  locally. In a browser that stores nothing from the start (some private
  windows) that view is "available online only"; where storing stopped, it is a
  storage failure. Both are refreshed like any other read.

## 4. What the sheet shows

The sync line and the read-only status come from the session state. Their
wording is in the [glossary](glossary.md); the states are:

| State | Shown as |
|---|---|
| Loading | Loading |
| Sending a command | Saving |
| Commands waiting to be sent | Changes pending |
| Everything confirmed | Saved |
| The outcome of the last command is not known yet | Confirming the last change |
| A command needs review | Needs review before continuing |
| A value was rejected | A value needs correction |
| The session expired | Sign in again to continue |
| A view that is not stored locally | Available online only |
| Local storage failed | Local storage unavailable; changes are not saved |
| Access was revoked or the character is gone | This character is unavailable |

Read-only reasons are distinct from "unavailable": storage failed (with a "Try
saving again" control where Web Locks exist), the browser has no Web Locks, or
another tab is editing. Only an expired sign-in, a failed refresh, a stopped
sync and a "not found" while the sheet is still shown add an alert next to the
sheet. The session board has none of these surfaces, so it shows each error and
a storage failure as one alert.

Session errors are codes: a kind, an optional reason, the server's message when
it sent one and an English diagnostic for logs and tests that is never shown.
The interface maps each code to a translated message through one helper.
Server messages for rejected values are shown as they come.

## 5. Retries and review

- Only commands with an idempotency key retry automatically.
- An outcome that is not known (a timeout, a lost connection) is confirmed by
  retrying with the same key, never by guessing.
- A definite `409` needs a fresh read and a new key. Sending again by itself is
  only for a command that would overwrite nothing of someone else; everything else
  needs an explicit retry. The client never guesses a revision or replays a known
  success.
- An expired attempt (its receipt is gone) is shown for review instead of being
  sent again.
- Offline placement of a campaign template freezes the fetched reference and
  asks for review if the template changed before the first commit.

## 6. What is stored offline

- Stored: sheets the person may read and edit, their rules packages, recent
  activity and authorized character thumbnails.
- Online only, never persisted: campaign catalogs and restricted template
  drafts, proposals, GM originals and other full-size images, the restricted
  display, composition changes, image changes and exports. A missing or offline
  image never blocks play; offline sheets show a placeholder.
- Started only with a connection: the sheet's actions (rolls among them), pushes,
  deck draws and shuffles and applying a roll. A result that arrives an hour
  later helps nobody at the table. A started action waits in the outbox like any
  other command, so a lost answer or a crash neither loses nor repeats it.

## 7. Privacy

- Cached data and in-flight requests are scoped to the account and membership
  generation. Sign-out, an account switch, leaving a campaign, revocation and
  loss of visibility purge what they cover and cancel late responses, so private
  data cannot reappear later.
- Authorization is checked again on reconnect. Information already received
  cannot be erased from an offline device, and the app never claims it can.
- A queue that has been sent is followed by a read of what it touched.
- Signing out names the number of changes that have not reached the server. It
  removes the data at once, also without a connection, and repeats at the next
  start whatever failed of it.
- Before a device becomes a player display, the private session and its cache
  are purged ([domain](domain.md#87-scenes-and-the-player-display)).

## 8. The app itself

A service worker keeps the files of the app, so every address of it opens without
a connection once it was opened with one (decision
[W42](decisions/W42-open-from-the-device.md)). It keeps nothing that a person
made or read; that is in the database of their account. A new version takes over
between two screens, never in the middle of one.
