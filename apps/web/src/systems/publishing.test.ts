import { expect, it } from "vitest";
import { isVersionNumber, nextVersion } from "./publishing.ts";

it("counts versions up", () => {
  expect(nextVersion(undefined, "patch")).toBe("1.0.0");
  expect(nextVersion("1.2.3", "patch")).toBe("1.2.4");
  expect(nextVersion("1.2.3", "minor")).toBe("1.3.0");
  expect(nextVersion("1.2.3", "major")).toBe("2.0.0");
});

it("knows a version number", () => {
  expect(["1.0.0", "0.10.2"].every(isVersionNumber)).toBe(true);
  expect(["1.0", "01.0.0", "1.0.0-beta", "", " 1.0.0"].some(isVersionNumber)).toBe(false);
});
