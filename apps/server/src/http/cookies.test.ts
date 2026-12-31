import { clearSessionCookie, readCookie, sessionCookieName, setSessionCookie } from "./cookies.ts";

describe("session cookie", () => {
  it("uses the __Host- prefix only when secure", () => {
    expect(sessionCookieName(true)).toBe("__Host-sweetroll_session");
    expect(sessionCookieName(false)).toBe("sweetroll_session");
  });

  it("reads one cookie from a header with several", () => {
    expect(readCookie("a=1; sweetroll_session=abc; b=2", "sweetroll_session")).toBe("abc");
    expect(readCookie("xsweetroll_session=abc", "sweetroll_session")).toBeUndefined();
    expect(readCookie("sweetroll_session=", "sweetroll_session")).toBeUndefined();
    expect(readCookie(undefined, "sweetroll_session")).toBeUndefined();
  });

  it("sets and clears with HttpOnly, SameSite=Lax and Secure when asked", () => {
    const expires = new Date("2027-01-01T00:00:00Z");
    expect(setSessionCookie("s", "v", expires, true)).toBe(
      "s=v; Path=/; HttpOnly; SameSite=Lax; Secure; Expires=Fri, 01 Jan 2027 00:00:00 GMT",
    );
    expect(clearSessionCookie("s", false)).toBe(
      "s=; Path=/; HttpOnly; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0",
    );
  });
});
