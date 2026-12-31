import { applyPreferences, DEFAULT_PREFERENCES, readPreferences } from "./preferences.ts";
import { devSignInProvider } from "./provider.ts";
import { isPersonalToken, isSessionSecret, newPersonalToken, newSecret } from "./secrets.ts";

describe("preferences", () => {
  it("fills in defaults for an empty or missing value", () => {
    expect(readPreferences({})).toEqual(DEFAULT_PREFERENCES);
    expect(readPreferences(null)).toEqual(DEFAULT_PREFERENCES);
  });

  it("keeps valid stored values and drops invalid or unknown ones", () => {
    expect(readPreferences({ theme: "dark", diceColor: "red", show3dDice: false, retired: 1 })).toEqual({
      theme: "dark",
      show3dDice: false,
      diceColor: DEFAULT_PREFERENCES.diceColor,
    });
  });

  it("applies only the fields a patch names", () => {
    const current = { ...DEFAULT_PREFERENCES, theme: "dark" as const };
    expect(applyPreferences(current, { diceColor: "#112233" })).toEqual({ ...current, diceColor: "#112233" });
    expect(applyPreferences(current, { theme: null })).toEqual({ ...current, theme: null });
  });
});

describe("development sign-in provider", () => {
  it("signs in as the named test user", async () => {
    expect(await devSignInProvider().verify({ code: "code-ada", redirectUri: "x" })).toEqual({
      provider: "dev",
      subject: "ada",
      email: "ada@example.test",
      displayName: "Ada",
    });
  });

  it.each(["ada", "code-", "code-Ada", "code-ada x", `code-${"a".repeat(41)}`])(
    "refuses %s",
    async (code) => {
      expect(await devSignInProvider().verify({ code, redirectUri: "x" })).toBeUndefined();
    },
  );
});

describe("secrets", () => {
  it("recognizes the formats it creates and nothing else", () => {
    expect(isSessionSecret(newSecret())).toBe(true);
    expect(isPersonalToken(newPersonalToken())).toBe(true);
    expect(isPersonalToken(newSecret())).toBe(false);
    expect(isSessionSecret("short")).toBe(false);
    expect(isPersonalToken("sr_pat_short")).toBe(false);
  });
});
