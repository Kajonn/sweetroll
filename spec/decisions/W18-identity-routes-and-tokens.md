# W18 Identity routes and personal tokens

Status: Taken on 2026-12-28 ("Accept W15 to W20 as proposed"). Proposed while implementing identity (P1.5 and P1.7).

## Decision

- Development sign-in is `/api/dev/signin` and accepts any `code-<name>`.
- The session read, sign-out and preferences are `GET` and `DELETE
  /api/v1/session` and `PATCH /api/v1/session/preferences`, with camelCase
  fields (`theme`, `show3dDice`, `diceColor`).
- Token management is under `/api/v1/personal-tokens`, for browser sessions
  only.
- Personal tokens are on outside production and off in production unless
  `SWEETROLL_PERSONAL_TOKENS=1`. The current app also required
  `SWEETROLL_LOCAL_API_TOKENS=1` locally. Real provider sign-in is the condition
  for turning them on in hosted environments.
- The session cookie is `__Host-sweetroll_session` when secure and
  `sweetroll_session` otherwise.
