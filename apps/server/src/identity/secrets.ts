import { createHash, randomBytes } from "node:crypto";

// Session cookies and personal access tokens are 256-bit random secrets. The
// database stores only their SHA-256 hashes, so a leaked table signs no one in.

const SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const PERSONAL_TOKEN_PREFIX = "sr_pat_";

export function newSecret(): string {
  return randomBytes(32).toString("base64url");
}

export function newPersonalToken(): string {
  return `${PERSONAL_TOKEN_PREFIX}${newSecret()}`;
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

/** Checked before any lookup, so malformed values never reach the database. */
export function isSessionSecret(value: string): boolean {
  return SECRET_PATTERN.test(value);
}

export function isPersonalToken(value: string): boolean {
  return (
    value.startsWith(PERSONAL_TOKEN_PREFIX) && SECRET_PATTERN.test(value.slice(PERSONAL_TOKEN_PREFIX.length))
  );
}
