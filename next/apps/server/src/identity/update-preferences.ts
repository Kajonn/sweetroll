import type { Feature } from "../kernel/command.ts";
import { applyPreferences, type Preferences, type PreferencesPatch, readPreferences } from "./preferences.ts";

type Account = { id: string; preferences: Preferences };

/** Changes the signed-in user's own preferences; only a browser session may. */
export const updatePreferences: Feature<PreferencesPatch, Account, Preferences, Preferences> = {
  kind: "preferences.update",
  scope: "session",
  async load(tx, _patch, principal) {
    const { rows } = await tx.query<{ id: string; preferences: unknown }>(
      "SELECT id, preferences FROM users WHERE id = $1 AND status = 'active' FOR UPDATE",
      [principal.userId],
    );
    const row = rows[0];
    return row && { id: row.id, preferences: readPreferences(row.preferences) };
  },
  canAccess: (principal, account) => account.id === principal.userId,
  decide(account, patch) {
    const next = applyPreferences(account.preferences, patch);
    return { ok: true, change: next, result: next, topics: [`user:${account.id}`] };
  },
  async save(tx, account, next) {
    await tx.query("UPDATE users SET preferences = $2::jsonb, updated_at = now() WHERE id = $1", [
      account.id,
      JSON.stringify(next),
    ]);
  },
};
