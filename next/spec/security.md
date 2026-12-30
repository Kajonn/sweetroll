# Security and privacy

## 1. Authorization

Roles give coarse capabilities; resource policy decides ownership, membership,
visibility and campaign settings. Every operation loads the resource first and
then checks the principal against it. A role claimed by the client is never
trusted. Policy is one table of rules per resource kind, used by every route
and by preview as a player.

| Capability | Creator | GM | Player | Independent |
|---|---|---|---|---|
| Edit own system draft | Yes | No | No | No |
| Publish own system | Yes | No | No | No |
| Create a campaign from an accessible system | Yes | Yes | Yes\* | Yes\* |
| Manage campaign members and settings | If GM | Yes | No | n/a |
| Read GM-only content | No | Yes | No | n/a |
| Edit an owned character | If owner | By policy | Yes | Yes |
| Read another character | No | Yes, by policy | By visibility | No |
| Reveal or reclassify content | If GM | Yes | No | n/a |

\* A player creates a campaign only by becoming its GM; the action is not in the
player workspace.

- GMs see the full state of attached sheets, disclosed to players (decision H2).
  This does not include owner-only notes or rolls whose audience excludes them.
- Authoring a system gives no access to campaigns, characters or their images.
- Inaccessible IDs read as `404`; a member whose role does not permit a command
  gets `403 forbidden`.

### 1.1 Privacy defaults

- Systems are private until shared; campaigns are never discoverable.
- GM content starts as GM only; player notes start as owner only.
- Private campaign and character content is never used for model training or
  recommendations without explicit consent and a separate design review.
- Accounts, characters, systems and campaigns can be exported in documented
  formats.
- A targeted roll shows the target values it read to the roll's audience.
- A response can use the source roll's audience or a narrower one, and the
  responder must be able to see the source roll under current membership.
- The ownership of system definitions, uploads and copies of shared systems is
  published in plain terms.

### 1.2 Required tests

- Direct object reference tests for every campaign, character, content,
  invitation, scene, display and asset route.
- A matrix test generated from the policy table: role, membership status,
  resource visibility, campaign policy and ownership.
- Revocation tests proving removed members lose HTTP and cached access at once.
- Preview as a player uses the same policy as real requests.

## 2. Risks and controls

| Risk | Control |
|---|---|
| Cross-campaign exposure | Policy in the owning feature; deny by default; scoped queries; object-level tests |
| Malicious expression | No executable code; typed syntax tree; size, depth, node and draw budgets; restricted context; fuzz tests |
| Malicious upload | Type allow-list; content validation; size quotas; malware scan; private storage; safe derivatives |
| Invitation theft | High-entropy token; only its hash stored; expiry; revocation; campaign review before joining |
| Session theft | Provider sign-in with PKCE; secure HttpOnly same-site cookies; rotation; Origin checks |
| Enumeration and scraping | Opaque IDs; rate limits; generic `404` |
| Privilege abuse | Audited admin tools; least privilege; support access needs a reason and a time-bounded grant |
| Sensitive logs | Allow-listed structured logs; tokens, content bodies, character state and signed URLs are redacted |

## 3. Sign-in, sessions and tokens

- Real provider sign-in (OpenID Connect) is required before release; which
  providers is open (decision OD-05). Provider tokens and claims never reach
  feature code.
- A browser session has one fixed expiry, stored in PostgreSQL and in the
  cookie (`SESSION_TTL_DAYS`, default 30). The cookie is
  `__Host-sweetroll_session` when secure and `sweetroll_session` otherwise
  (decision [W18](decisions/W18-identity-routes-and-tokens.md)).
  Signing in again replaces the previous session atomically. Only active users
  resolve to a principal.
- Cookie-authenticated writes need an exact allowed origin
  (`ALLOWED_ORIGINS`), or same-origin Fetch Metadata when Origin is absent.
  Bearer requests authenticate on their own.
- If the session lookup itself fails, for example because no database connection
  is free, the request gets `503 temporarily_unavailable` with `Retry-After`
  and the cookie is kept. Only an unknown, revoked or expired session clears it.
- **Personal access tokens.** People issue, list and revoke tokens from a
  browser session in Account. Only a digest is stored. A token has an expiry and
  up to six scopes: `systems:read`, `systems:write`, `characters:read`,
  `characters:write`, `campaigns:read`, `campaigns:write`. A write scope
  includes read for the same area; read never implies write. Commands that
  change a character and its campaign (campaign character creation, assign,
  claim, adopt) need both write scopes. Tokens are available outside production
  and in production only with `SWEETROLL_PERSONAL_TOKENS=1`, which waits for
  real provider sign-in.
- **Development and acceptance sign-in.** Development sign-in accepts any
  `code-<name>`, so tests can sign in as many people. `SWEETROLL_TEST_AUTH=1`
  enables the deterministic test identity in an acceptance environment, and the
  web app shows its sign-in button only when the server reports it enabled. It
  never counts as production sign-in.

## 4. Request budgets

Budgets are per account and minute (decision
[W5](decisions/W05-rate-limits.md); numbers in decision
[W19](decisions/W19-request-budget-numbers.md)).

| Budget | Counted | Limit |
|---|---|---|
| Reads (`GET`, `HEAD`) | In each process | 600 |
| Requests without a principal | In each process, per client IP | 120 |
| Requests of a paired display | In each process, per display | 600 |
| Writes | In PostgreSQL, shared by replicas | 120 |
| Validate | In PostgreSQL | 12, and also a write |
| Publish | In PostgreSQL | 6, and also a write |
| Upload | In PostgreSQL | 30, and also a write |

- A costly write spends its own bucket first. A request that bucket refuses
  spends nothing from the write budget; a request the write budget refuses is
  refunded to its bucket.
- A refused request gets `429 rate_limited` with `Retry-After`. If a budget
  check itself fails, the request gets `503 temporarily_unavailable` with
  `Retry-After`.
- **Displays.** The screens of a venue share an address, so a display with access
  spends only its own budget. What is asked with a wrong secret, or for a scene of
  another campaign, is charged to the client IP, and an address whose budget is
  spent gets `429` for every display until the next minute.
- **Display pairing.** `POST /displays/redeem` (no account) allows 10 attempts
  per client IP a minute, counting every attempt, and 120 failed redemptions
  (wrong, expired or unknown code) per process a minute. A correct code always
  redeems, so nobody can block pairing; when the failure budget is spent,
  invalid codes get `429` instead of `404`, which reveals nothing more. Codes
  are 8 characters drawn uniformly by rejection sampling from a 36-character
  alphabet, live 5 minutes and work once. The counters hold at most
  50,000 addresses. A campaign has at most five live codes.
- Client IPs come from `X-Forwarded-For` only for proxies listed in
  `TRUSTED_PROXY_CIDRS`; if the header arrives while none are configured, the
  server logs one warning.

## 5. Headers

- API and web responses deny framing and referrer disclosure.
- The content security policy of the page limits resources to the app's origin,
  allows local image previews and authorizes the one inline script (the theme, and the first
  requests) by its hash.
  Every other answer allows nothing at all.
- HTTPS deployments send HSTS.
- Protected responses are `no-store`; image bytes are `private, no-store`.
- Metrics need a separate scraper token and are off by default.
