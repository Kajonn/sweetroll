import { afterEach, expect, it } from "vitest";
import { formatNumber, setLanguage, texts } from "./texts.ts";

const t = texts("rolls", {
  title: "Rolls",
  by: "{name} rolled {total}",
  cards: { one: "{count} card in {deck}", other: "{count} cards in {deck}" },
});

afterEach(() => setLanguage("en"));

it("fills in names and numbers", () => {
  expect(t("title")).toBe("Rolls");
  expect(t("by", { name: "Rowan", total: 1234 })).toBe("Rowan rolled 1,234");
});

it("chooses the form that the count asks for", () => {
  expect(t("cards", { count: 1, deck: "Omens" })).toBe("1 card in Omens");
  expect(t("cards", { count: 0, deck: "Omens" })).toBe("0 cards in Omens");
});

it("does not fill in again what a value contains", () => {
  expect(t("by", { name: "{total}", total: 3 })).toBe("{total} rolled 3");
});

it("uses another language, and English where that has no words yet", () => {
  setLanguage("sv", { rolls: { by: "{name} slog {total}" } });
  expect(t("by", { name: "Rowan", total: 1234.5 })).toBe("Rowan slog 1\u00a0234,5");
  expect(t("title")).toBe("Rolls");
  expect(formatNumber(0.5)).toBe("0,5");
});

it("asks for the values that a text needs", () => {
  // @ts-expect-error the name is missing
  t("by", { total: 3 });
  // @ts-expect-error there is no such text
  expect(() => t("nothing")).toThrow();
});
