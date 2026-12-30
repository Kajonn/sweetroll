import {
  type Preferences,
  type PreferencesPatch,
  Preferences as PreferencesSchema,
} from "@sweetroll/contracts";
import { Value } from "@sinclair/typebox/value";

// Account preferences live in one JSONB column on the user. Reads fill in
// defaults and drop values that no longer validate, so adding a preference
// needs no schema change and an old stored value never breaks the session.

export type { Preferences, PreferencesPatch };

export const DEFAULT_PREFERENCES: Preferences = Object.freeze({
  theme: null,
  show3dDice: true,
  diceColor: "#4c79c9",
});

const KEYS = Object.keys(DEFAULT_PREFERENCES) as (keyof Preferences)[];

export function readPreferences(stored: unknown): Preferences {
  const source = typeof stored === "object" && stored !== null ? (stored as Record<string, unknown>) : {};
  const result: Record<string, unknown> = { ...DEFAULT_PREFERENCES };
  for (const key of KEYS) {
    const candidate = { ...DEFAULT_PREFERENCES, [key]: source[key] };
    if (key in source && Value.Check(PreferencesSchema, candidate)) result[key] = source[key];
  }
  return result as Preferences;
}

export function applyPreferences(current: Preferences, patch: PreferencesPatch): Preferences {
  const next: Record<string, unknown> = { ...current };
  for (const key of KEYS) {
    if (patch[key] !== undefined) next[key] = patch[key];
  }
  return next as Preferences;
}
