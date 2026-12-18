// The session cookie. A secure deployment uses the `__Host-` prefix, which
// browsers accept only over HTTPS, for path `/` and without a domain, so a
// sibling subdomain cannot set or overwrite it.

export function sessionCookieName(secure: boolean): string {
  return secure ? "__Host-sweetroll_session" : "sweetroll_session";
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (header === undefined) return undefined;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() === name) {
      const value = part.slice(separator + 1).trim();
      return value.length > 0 ? value : undefined;
    }
  }
  return undefined;
}

function attributes(secure: boolean): string {
  return `Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** The value is a base64url secret, so it needs no encoding. */
export function setSessionCookie(name: string, value: string, expires: Date, secure: boolean): string {
  return `${name}=${value}; ${attributes(secure)}; Expires=${expires.toUTCString()}`;
}

export function clearSessionCookie(name: string, secure: boolean): string {
  return `${name}=; ${attributes(secure)}; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0`;
}
