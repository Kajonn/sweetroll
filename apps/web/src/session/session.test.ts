import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Call } from "../api/call.ts";
import { deviceSetting } from "./device.ts";
import { createSession } from "./session.ts";
import { resolveTheme } from "./theme.ts";

const PREFERENCES = { theme: "dark" as const, show3dDice: true, diceColor: "#224b40" };
const person = (id: string) => ({
  state: "authenticated" as const,
  via: "session" as const,
  scopes: [],
  user: { id, displayName: id.toUpperCase(), locale: "en" },
  preferences: PREFERENCES,
  simulatedDice: false,
});
const lost = () => Promise.reject(new ApiError("unreachable", "", 0));

/** A page of the app: the server's answers by route, and what the page did. */
function open(answers: Record<string, () => unknown>) {
  const asked: string[] = [];
  const call = (async (route: string) => {
    asked.push(route);
    return answers[route]?.();
  }) as Call;
  const forget = vi.fn(async () => {});
  const reload = vi.fn();
  return { session: createSession({ call, forget, reload }), asked, forget, reload };
}

const signedIn = async (id: string) => {
  const page = open({ "GET /session": () => person(id) });
  await page.session.check();
  return page;
};

beforeEach(() => localStorage.clear());

describe("the session", () => {
  it("opens with the remembered account before the server answers", async () => {
    expect(open({}).session.get()).toEqual({ status: "starting" });
    await signedIn("ada");
    const { session } = open({ "GET /session": lost });
    expect(session.get()).toMatchObject({ status: "signed-in", trust: "unchecked", account: { id: "ada" } });
    await session.check();
    expect(session.get()).toMatchObject({ status: "signed-in", trust: "unchecked" });
  });

  it("says when it cannot find out who is there", async () => {
    const { session } = open({ "GET /session": lost });
    await session.check();
    expect(session.get()).toEqual({ status: "unreachable" });
  });

  it("keeps an expired account readable until someone signs in", async () => {
    await signedIn("ada");
    let answer: unknown = { state: "session_expired" };
    const { session, forget } = open({ "GET /session": () => answer });
    await session.check();
    expect(session.get()).toMatchObject({ status: "signed-in", trust: "expired" });
    expect(forget).not.toHaveBeenCalled();

    answer = person("ada");
    await session.signedIn();
    expect(session.get()).toMatchObject({ trust: "confirmed" });
    session.expired();
    expect(session.get()).toMatchObject({ trust: "expired" });
    expect(forget).not.toHaveBeenCalled();
  });

  it("removes the data of the one before when someone else signs in", async () => {
    await signedIn("ada");
    const { session, forget } = open({ "GET /session": () => person("bo") });
    const shown: string[] = [];
    session.subscribe(() => shown.push(session.get().status));
    await session.check();
    expect(shown).toEqual(["starting", "signed-in"]);
    expect(forget).toHaveBeenCalledExactlyOnceWith("ada");
    expect(session.get()).toMatchObject({ account: { id: "bo" }, trust: "confirmed" });
  });

  it("signs out at once without a network, and tells the server later", async () => {
    await signedIn("ada");
    let online = false;
    const answers = {
      "GET /session": () => person("ada"),
      "DELETE /session": () => (online ? undefined : lost()),
    };
    const first = open(answers);
    await first.session.signOut();
    expect(first.forget).toHaveBeenCalledWith("ada");
    expect(first.session.get()).toEqual({ status: "signed-out", ending: true });

    // The cookie still works, but the next start does not sign in with it.
    const next = open(answers);
    await next.session.check();
    expect(next.asked).toEqual(["DELETE /session"]);
    expect(next.session.get()).toEqual({ status: "signed-out", ending: true });
    online = true;
    await next.session.check();
    expect(next.session.get()).toEqual({ status: "signed-out", ending: false });
  });

  it("removes the data at the next start when that failed", async () => {
    await signedIn("ada");
    const answers = { "DELETE /session": () => undefined };
    const first = open(answers);
    first.forget.mockRejectedValue(new Error("busy"));
    await first.session.signOut();
    expect(first.session.get()).toEqual({ status: "signed-out", ending: true });
    const next = open(answers);
    await next.session.check();
    expect(next.forget).toHaveBeenCalledWith("ada");
    expect(next.session.get()).toEqual({ status: "signed-out", ending: false });
  });

  it("is over when the server no longer knows the session that should end", async () => {
    await signedIn("ada");
    const { session } = open({
      "DELETE /session": () => Promise.reject(new ApiError("unauthenticated", "", 401)),
    });
    await session.signOut();
    expect(session.get()).toEqual({ status: "signed-out", ending: false });
  });

  it("ignores an answer to a question from before the sign-out", async () => {
    await signedIn("ada");
    let answer = (_: unknown) => {};
    const { session } = open({ "GET /session": () => new Promise((resolve) => (answer = resolve)) });
    const checking = session.check();
    await session.signOut();
    answer(person("ada"));
    await checking;
    expect(session.get()).toMatchObject({ status: "signed-out" });
    expect(localStorage.getItem("sweetroll.account")).toBeNull();
  });

  it("follows what another tab does", async () => {
    const { session, reload } = await signedIn("ada");
    const elsewhere = (value: unknown) => {
      if (value === null) localStorage.removeItem("sweetroll.account");
      else localStorage.setItem("sweetroll.account", JSON.stringify(value));
      window.dispatchEvent(new StorageEvent("storage", { key: "sweetroll.account" }));
    };
    elsewhere({ id: "ada", displayName: "ADA", preferences: { ...PREFERENCES, theme: "light" } });
    expect(session.get()).toMatchObject({ account: { preferences: { theme: "light" } } });
    elsewhere(null);
    expect(session.get()).toMatchObject({ status: "signed-out" });
    expect(reload).not.toHaveBeenCalled();
    elsewhere({ id: "bo" });
    expect(reload).toHaveBeenCalledOnce();
  });

  it("remembers changed preferences for the next start", async () => {
    await signedIn("ada");
    const answers = { "PATCH /session/preferences": () => ({ ...PREFERENCES, theme: "light" }) };
    await open(answers).session.changePreferences({ theme: "light" });
    expect(open({}).session.get()).toMatchObject({ account: { preferences: { theme: "light" } } });
  });
});

describe("a device setting", () => {
  it("lasts as long as the page when the browser refuses to store it", () => {
    const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const setting = deviceSetting("x");
    const heard = vi.fn();
    setting.subscribe(heard);
    setting.write("on");
    expect(setting.read()).toBe("on");
    expect(heard).toHaveBeenCalledOnce();
    refuse.mockRestore();
  });
});

describe("the theme", () => {
  it("is this device's, then the account's, then the system's", () => {
    expect(resolveTheme("light", "dark", true)).toBe("light");
    expect(resolveTheme(null, "dark", false)).toBe("dark");
    expect(resolveTheme(null, "system", true)).toBe("dark");
    expect(resolveTheme("odd", null, false)).toBe("light");
  });
});
