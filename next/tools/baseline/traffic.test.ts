import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { countByKey, isApiCall, median, requestKey, scriptSizes, startedBetween } from "./traffic.ts";

const ORIGIN = "http://localhost:4174";
const ID = "722d254a-a282-4592-a9c4-46c9e40dacb3";
const get = (path: string, startedAt = 0) => ({ url: `${ORIGIN}${path}`, method: "GET", startedAt });

describe("baseline traffic", () => {
  it("groups requests by method and path, with identifiers replaced", () => {
    expect(requestKey(get(`/api/characters/${ID}/portrait?size=2`))).toBe("GET /api/characters/:id/portrait");
    expect(
      countByKey([get("/api/me"), get(`/api/characters/${ID}`), get("/api/me"), get("/api/me/preferences")]),
    ).toEqual({ "GET /api/me": 2, "GET /api/characters/:id": 1, "GET /api/me/preferences": 1 });
  });

  it("counts only same-origin requests under the server paths as API calls", () => {
    const paths = ["/api/", "/dev/"];
    expect(isApiCall(get("/api/me"), ORIGIN, paths)).toBe(true);
    expect(isApiCall(get("/dev/signin/codes"), ORIGIN, paths)).toBe(true);
    expect(isApiCall(get("/assets/index.js"), ORIGIN, paths)).toBe(false);
    expect(isApiCall({ url: "https://fonts.example/api/x" }, ORIGIN, paths)).toBe(false);
  });

  it("sizes scripts gzip-compressed, the largest first", () => {
    const small = Buffer.from("let a = 1;");
    const large = Buffer.from("export const value = 'x';\n".repeat(400));
    const sizes = scriptSizes([
      { ...get("/assets/small.js"), resourceType: "script", transferBytes: 40, scriptBody: small },
      { ...get("/api/me"), resourceType: "fetch", transferBytes: 300 },
      { ...get("/assets/large.js"), resourceType: "script", transferBytes: 900, scriptBody: large },
      { ...get("/sw.js"), resourceType: "script", transferBytes: 30 },
    ]);
    expect(sizes.map((size) => size.url)).toEqual(["/assets/large.js", "/assets/small.js", "/sw.js"]);
    expect(sizes[2]?.gzipBytes).toBe(30);
    expect(sizes[0]).toMatchObject({ transferBytes: 900, gzipBytes: gzipSync(large, { level: 9 }).length });
  });

  it("takes medians and time windows", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(() => median([])).toThrow();
    const requests = [get("/a", 10), get("/b", 20), get("/c", 30)];
    expect(startedBetween(requests, 10, 30).map((r) => r.url)).toEqual([`${ORIGIN}/a`, `${ORIGIN}/b`]);
    expect(startedBetween(requests, 20)).toHaveLength(2);
  });
});
