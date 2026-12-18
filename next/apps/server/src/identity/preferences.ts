import { type Static, Type } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";

// Account preferences live in one JSONB column on the user. Reads fill in
// defaults and drop values that no longer validate, so adding a preference
// needs no schema change and an old stored value never breaks the session.

export const ThemeSchema = Type.Union([Type.Literal("light"), Type.Literal("dark"), Type.Literal("system")]);

export const PreferencesSchema = Type.Object(
  {
    /** `null` follows the active system's theme. */
    theme: Type.Union([ThemeSchema, Type.Null()]),
    show3dDice: Type.Boolean(),
    diceColor: Type.String({ pattern: "^#[0-9A-Fa-f]{6}$" }),
  },
  { additionalProperties: false },
);

export type Preferences = Static<typeof PreferencesSchema>;

export const PreferencesPatchSchema = Type.Partial(PreferencesSchema, { additionalProperties: false });

export type PreferencesPatch = Static<typeof PreferencesPatchSchema>;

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
