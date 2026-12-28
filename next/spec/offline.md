# Offline

Groups play at tables with unreliable connections, so offline reading and
queued writes are part of the MVP. The client keeps a server cache and an
outbox, and nothing else (decision [W7](decisions/W07-cache-and-outbox.md)).

## 1. Guarantees

- A phone sheet and its last known values render without a connection.
- Writes made offline are queued and sent on reconnect with their idempotency
  key, so a retry never spends a resource or rolls twice.
- A conflict surfaces as a review through the revision check; nothing is
  silently overwritten.
- Only one tab per browser edits a character.
- When access is revoked, the next read purges the cached copy and hides the
  sheet.
- Acknowledged state is never lost, and the person can always see whether a
  change is saved, pending or needs review.

## 2. Model

1. **Server cache.** Authorized reads, persisted in IndexedDB, scoped to the
   signed-in account. It is the offline read path and the only copy of server
   state. Screens render from it first, then refresh.
2. **Outbox.** Pending commands in IndexedDB, each with its idempotency key and
   expected revision, sent in order. A `409` moves the command to a review list,
   where the person retries it on the new state with a new key or discards it.
3. **View.** The cached server state with the pending commands applied locally
   by the rules package, shown as estimates until the server confirms them.
   Resource changes are estimated in order.

Refresh happens on change events
([api](api.md#5-real-time)), on open, on reconnect, when the page becomes
visible and after each command (from its response). A fallback refresh of about
60 seconds covers lost event connections.

## 3. Editing lock

- One tab per browser holds the editing lock (Web Locks) for a character and
  sends its outbox. Other tabs show the cached view read-only and follow the
  cache as it changes.
- A tab may edit only while it holds the lock and can write to local storage.
  The same check guards the controls and the commands, so a refused command is
  neither queued nor sent.
- If local storage fails, the tab gives up the lock so another tab or browser
  profile can take over, and stays read-only until the person asks to edit
  again, which retries storage first. Storage availability is a state of its
  own: only that retry clears it, and no other error (offline, failed refresh,
  sign-in, conflict, review) replaces it.
- A signed-in, online person can still read a sheet that cannot be stored
  locally. That view is online only and refreshed like any other read.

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
- A definite `409` needs fresh reads and an explicit retry with a new key; the
  client never guesses a revision or replays a known success.
- An expired attempt (its receipt is gone) is shown for review instead of being
  sent again.
- Offline placement of a campaign template freezes the fetched reference and
  asks for review if the template changed before the first commit.

## 6. What is stored offline

- Stored: sheets the person may read and edit, their rules packages, recent
  activity and authorized character thumbnails.
- Online only, never persisted: campaign catalogs and restricted template
  drafts, proposals, GM originals and other full-size images, the restricted
  display, composition changes, pushes, deck draws and shuffles, applying a
  roll, image changes and exports. A missing or offline image never blocks
  play; offline sheets show a placeholder.

## 7. Privacy

- Cached data and in-flight requests are scoped to the account and membership
  generation. Sign-out, an account switch, leaving a campaign, revocation and
  loss of visibility purge what they cover and cancel late responses, so private
  data cannot reappear later.
- Authorization is checked again on reconnect. Information already received
  cannot be erased from an offline device, and the app never claims it can.
- A successful command refreshes the summaries, roster and revisions it touched
  before the next command.
- Before a device becomes a player display, the private session and its cache
  are purged ([domain](domain.md#87-scenes-and-the-player-display)).
