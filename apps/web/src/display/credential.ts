import type { Credential } from "./watch.ts";

// The secret of a display stays with its tab: it survives a new load of the
// page, and goes when the tab does.

const KEY = "sweetroll.display";

export function credentialOf(): Credential | undefined {
  try {
    const kept: Partial<Credential> | null = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
    if (typeof kept?.displayId !== "string" || typeof kept.secret !== "string") return undefined;
    return { displayId: kept.displayId, secret: kept.secret };
  } catch {
    return undefined;
  }
}

export function keepCredential(credential: Credential | undefined): void {
  try {
    if (credential) sessionStorage.setItem(KEY, JSON.stringify(credential));
    else sessionStorage.removeItem(KEY);
  } catch {
    // It works until the page is loaded again.
  }
}
