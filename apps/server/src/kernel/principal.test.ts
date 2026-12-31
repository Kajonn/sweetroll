import { hasScope, sessionPrincipal, tokenPrincipal } from "./principal.ts";

describe("hasScope", () => {
  it("gives a browser session every scope", () => {
    const session = sessionPrincipal("u");
    expect(hasScope(session, "systems:write")).toBe(true);
    expect(hasScope(session, "campaigns:read")).toBe(true);
  });

  it("lets a write scope read the same area and nothing else", () => {
    const token = tokenPrincipal("u", ["characters:write"]);
    expect(hasScope(token, "characters:write")).toBe(true);
    expect(hasScope(token, "characters:read")).toBe(true);
    expect(hasScope(token, "campaigns:read")).toBe(false);
  });

  it("does not let a read scope write", () => {
    expect(hasScope(tokenPrincipal("u", ["systems:read"]), "systems:write")).toBe(false);
  });
});
