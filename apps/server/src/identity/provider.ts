// A sign-in provider turns an authorization code from the provider's redirect
// into verified claims. A real OpenID Connect provider plugs in here; until
// one is configured, development and test deployments use the deterministic
// provider below.

export type VerifiedClaims = {
  readonly provider: string;
  readonly subject: string;
  readonly email: string;
  readonly displayName?: string;
};

export type AuthorizationCode = { readonly code: string; readonly redirectUri: string };

export interface SignInProvider {
  /** `undefined` when the code is invalid, expired or already used. */
  verify(input: AuthorizationCode): Promise<VerifiedClaims | undefined>;
}

const DEV_CODE = /^code-([a-z][a-z0-9-]{0,39})$/;

/** Codes the development sign-in screen offers; any `code-<name>` works. */
export const SUGGESTED_DEV_CODES = ["code-dev", "code-ada", "code-bob", "code-cara"] as const;

/**
 * Accepts `code-<name>` and signs in as the test user `<name>`, so tests and
 * local development can act as any number of distinct people. Never offered
 * when development sign-in is locked.
 */
export function devSignInProvider(): SignInProvider {
  return {
    async verify({ code }) {
      const name = DEV_CODE.exec(code)?.[1];
      if (name === undefined) return undefined;
      return {
        provider: "dev",
        subject: name,
        email: `${name}@example.test`,
        displayName: name.charAt(0).toUpperCase() + name.slice(1),
      };
    },
  };
}
