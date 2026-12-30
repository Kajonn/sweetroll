import { expect, it } from "vitest";
import { agoText } from "./Ago.tsx";

const NOW = Date.parse("2026-12-30T12:00:00Z");

it.each([
  ["2026-12-30T11:59:30Z", "now"],
  // The clock of a server can be ahead of the clock of a device.
  ["2026-12-30T12:03:00Z", "now"],
  ["2026-12-30T11:58:10Z", "1 minute ago"],
  ["2026-12-30T11:00:00Z", "1 hour ago"],
  ["2026-12-29T11:00:00Z", "yesterday"],
  ["2026-12-24T11:00:00Z", "6 days ago"],
  ["2026-12-01T11:00:00Z", "Dec 1, 2026"],
])("%s is %s", (at, text) => {
  expect(agoText(at, NOW)).toBe(text);
});
