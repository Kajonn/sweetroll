import { expect, it } from "vitest";
import { initials } from "./initials.ts";

it("takes the first and the last word of a name, and a number whole", () => {
  expect(initials("Rowan")).toBe("R");
  expect(initials(" ash of  the Marches ")).toBe("AM");
  expect(initials("Goblin 12")).toBe("G12");
  expect(initials("🐺 pack")).toBe("🐺P");
  expect(initials("")).toBe("");
});
