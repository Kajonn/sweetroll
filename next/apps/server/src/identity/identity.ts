import type { Pool } from "pg";
import { type TransactionPool, withTransaction } from "../platform/transactions.ts";
import type { Scope } from "../kernel/principal.ts";
import { type Preferences, readPreferences } from "./preferences.ts";
import type { AuthorizationCode, SignInProvider } from "./provider.ts";
import { hashSecret, isPersonalToken, isSessionSecret, newPersonalToken, newSecret } from "./secrets.ts";

// Sign-in, sessions and personal access tokens. These writes stay outside
// the command pipeline on purpose: their results are secrets, and a receipt
// that replays a secret would store it.

export const MAX_ACTIVE_TOKENS = 20;

export type SignedIn = { token: string; userId: string; sessionId: string; expiresAt: Date };

export type SignInResult =
  | { ok: true; session: SignedIn }
  | { ok: false; reason: "invalid_code" | "account_unavailable" };

export type SessionLookup =
  | { state: "authenticated"; userId: string; sessionId: string }
  | { state: "anonymous" }
  | { state: "session_expired" };

export type TokenMetadata = {
  id: string;
  label: string;
  scopes: Scope[];
  createdAt: Date;
  expiresAt: Date;
};

export type IssuedToken = TokenMetadata & { token: string };

export type UserView = {
  id: string;
  displayName: string | null;
  locale: string;
  preferences: Preferences;
};

export type IdentityDependencies = {
  pool: Pool & TransactionPool;
  provider: SignInProvider;
  sessionTtlMs: number;
  now?: () => Date;
};

type TokenRow = { id: string; label: string; scopes: Scope[]; created_at: Date; expires_at: Date };

function metadata(row: TokenRow): TokenMetadata {
  return {
    id: row.id,
    label: row.label,
    scopes: row.scopes,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

export type Identity = ReturnType<typeof createIdentity>;

export function createIdentity(deps: IdentityDependencies) {
  const { pool } = deps;
  const now = deps.now ?? (() => new Date());

  return {
    /**
     * Verifies the code, finds or creates the user, and starts a session. A
     * previous session presented with the request is revoked, so signing in
     * always rotates the cookie.
     */
    async signIn(code: AuthorizationCode, previousToken?: string): Promise<SignInResult> {
      const claims = await deps.provider.verify(code);
      if (claims === undefined) return { ok: false, reason: "invalid_code" };
      const token = newSecret();
      const expiresAt = new Date(now().getTime() + deps.sessionTtlMs);
      return withTransaction(pool, async (tx) => {
        // Two first sign-ins of the same person must not create two users.
        await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
          `identity:${claims.provider}:${claims.subject}`,
        ]);
        const found = await tx.query<{ user_id: string; status: string }>(
          `SELECT i.user_id, u.status FROM external_identities i JOIN users u ON u.id = i.user_id
           WHERE i.provider = $1 AND i.subject = $2`,
          [claims.provider, claims.subject],
        );
        let userId = found.rows[0]?.user_id;
        if (userId !== undefined) {
          if (found.rows[0]?.status !== "active")
            return { ok: false, reason: "account_unavailable" } as const;
          await tx.query("UPDATE external_identities SET email = $3 WHERE provider = $1 AND subject = $2", [
            claims.provider,
            claims.subject,
            claims.email,
          ]);
        } else {
          const created = await tx.query<{ id: string }>(
            "INSERT INTO users (display_name) VALUES ($1) RETURNING id",
            [claims.displayName?.slice(0, 80) || null],
          );
          userId = (created.rows[0] as { id: string }).id;
          await tx.query(
            "INSERT INTO external_identities (provider, subject, user_id, email) VALUES ($1, $2, $3, $4)",
            [claims.provider, claims.subject, userId, claims.email],
          );
        }
        if (previousToken !== undefined && isSessionSecret(previousToken)) {
          await tx.query(
            "UPDATE sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL",
            [hashSecret(previousToken)],
          );
        }
        const session = await tx.query<{ id: string }>(
          "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3) RETURNING id",
          [userId, hashSecret(token), expiresAt],
        );
        const sessionId = (session.rows[0] as { id: string }).id;
        return { ok: true, session: { token, userId, sessionId, expiresAt } } as const;
      });
    },

    /**
     * Unknown, revoked and suspended sessions are anonymous. An expired one is
     * reported separately so the client can offer to sign in again. A
     * database failure throws: it says nothing about the cookie.
     */
    async resolveSession(token: string): Promise<SessionLookup> {
      if (!isSessionSecret(token)) return { state: "anonymous" };
      const { rows } = await pool.query<{
        id: string;
        user_id: string;
        expires_at: Date;
        revoked_at: Date | null;
        status: string;
      }>(
        `SELECT s.id, s.user_id, s.expires_at, s.revoked_at, u.status
         FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1`,
        [hashSecret(token)],
      );
      const row = rows[0];
      if (row === undefined || row.revoked_at !== null || row.status !== "active")
        return { state: "anonymous" };
      if (row.expires_at.getTime() <= now().getTime()) return { state: "session_expired" };
      return { state: "authenticated", userId: row.user_id, sessionId: row.id };
    },

    async signOut(token: string): Promise<void> {
      if (!isSessionSecret(token)) return;
      await pool.query(
        "UPDATE sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL",
        [hashSecret(token)],
      );
    },

    async resolveToken(
      token: string,
    ): Promise<{ userId: string; tokenId: string; scopes: Scope[] } | undefined> {
      if (!isPersonalToken(token)) return undefined;
      const { rows } = await pool.query<{ id: string; user_id: string; scopes: Scope[] }>(
        `SELECT t.id, t.user_id, t.scopes FROM personal_access_tokens t JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = $1 AND t.revoked_at IS NULL AND t.expires_at > $2 AND u.status = 'active'`,
        [hashSecret(token), now()],
      );
      const row = rows[0];
      return row && { userId: row.user_id, tokenId: row.id, scopes: row.scopes };
    },

    /** Which of these sessions and tokens can still be used. */
    async liveCredentials(ids: readonly string[]): Promise<ReadonlySet<string>> {
      const { rows } = await pool.query<{ id: string }>(
        `SELECT c.id FROM (
           SELECT id, user_id, expires_at, revoked_at FROM sessions WHERE id = ANY($1)
           UNION ALL
           SELECT id, user_id, expires_at, revoked_at FROM personal_access_tokens WHERE id = ANY($1)
         ) c JOIN users u ON u.id = c.user_id
         WHERE c.revoked_at IS NULL AND c.expires_at > $2 AND u.status = 'active'`,
        [ids, now()],
      );
      return new Set(rows.map(({ id }) => id));
    },

    /** `undefined` when the user already holds the maximum number of active tokens. */
    async issueToken(
      userId: string,
      input: { label: string; scopes: readonly Scope[]; expiresInDays: number },
    ): Promise<IssuedToken | undefined> {
      const token = newPersonalToken();
      const issuedAt = now();
      const expiresAt = new Date(issuedAt.getTime() + input.expiresInDays * 86_400_000);
      return withTransaction(pool, async (tx) => {
        // Serializes issuance per user so two requests cannot both pass the limit.
        await tx.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [userId]);
        const { rows } = await tx.query<TokenRow>(
          `INSERT INTO personal_access_tokens (user_id, token_hash, label, scopes, created_at, expires_at)
           SELECT $1, $2, $3, $4, $5, $6
           WHERE (SELECT count(*) FROM personal_access_tokens
                  WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > $5) < $7
           RETURNING id, label, scopes, created_at, expires_at`,
          [userId, hashSecret(token), input.label, input.scopes, issuedAt, expiresAt, MAX_ACTIVE_TOKENS],
        );
        const row = rows[0];
        return row && { ...metadata(row), token };
      });
    },

    async listTokens(userId: string): Promise<TokenMetadata[]> {
      const { rows } = await pool.query<TokenRow>(
        `SELECT id, label, scopes, created_at, expires_at FROM personal_access_tokens
         WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > $2
         ORDER BY created_at DESC, id DESC`,
        [userId, now()],
      );
      return rows.map(metadata);
    },

    /** False when the user has no such token. Revoking twice is not an error. */
    async revokeToken(userId: string, tokenId: string): Promise<boolean> {
      const result = await pool.query(
        "UPDATE personal_access_tokens SET revoked_at = coalesce(revoked_at, now()) WHERE user_id = $1 AND id = $2",
        [userId, tokenId],
      );
      return result.rowCount === 1;
    },

    async loadUser(userId: string): Promise<UserView | undefined> {
      const { rows } = await pool.query<{
        id: string;
        display_name: string | null;
        locale: string;
        preferences: unknown;
      }>("SELECT id, display_name, locale, preferences FROM users WHERE id = $1 AND status = 'active'", [
        userId,
      ]);
      const row = rows[0];
      return (
        row && {
          id: row.id,
          displayName: row.display_name,
          locale: row.locale,
          preferences: readPreferences(row.preferences),
        }
      );
    },
  };
}
