import { randomUUID } from "node:crypto";

import { expect } from "vitest";

import { scenario } from "./runner.ts";

/**
 * Two people sign in through the development provider and each gets a
 * scoped token. Each token reads its own session, holds exactly the scopes
 * it was issued with, and cannot manage tokens or account settings, which
 * stay with the browser session.
 */
scenario(
  "people sign in, hold scoped tokens and keep account settings to the browser",
  async ({ actor, phase }) => {
    await phase("Sign in");
    const ada = await actor("ada", ["characters:write", "campaigns:read"]);
    const bob = await actor("bob", ["systems:read"]);
    expect(ada.actorId).not.toBe(bob.actorId);

    await phase("Read the session with a token");
    const adaSession = await ada.json<{ scopes: string[] }>("GET /session");
    expect(adaSession).toMatchObject({ state: "authenticated", via: "token", user: { id: ada.actorId } });
    expect([...adaSession.scopes].sort()).toEqual(["campaigns:read", "characters:write"]);
    expect(await bob.json("GET /session")).toMatchObject({
      user: { id: bob.actorId },
      scopes: ["systems:read"],
    });

    await phase("Tokens cannot manage the account");
    await ada.status("GET /personal-tokens", 403);
    await ada.status("POST /personal-tokens", 403, {
      label: "more",
      scopes: ["systems:read"],
      expiresInDays: 1,
    });
    await ada.status("PATCH /session/preferences", 403, { idempotencyKey: randomUUID(), theme: "dark" });
  },
  { usesFixture: false },
);
