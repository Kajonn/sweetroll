import { expect, test } from "vitest";
import { linkOf, tokenIn } from "./invitation-link.ts";

test("finds the token in a link, and in a token alone", () => {
  const link = linkOf("ab-C_9", "https://sweetroll.example");
  expect(link).toBe("https://sweetroll.example/campaigns/join#ab-C_9");
  for (const text of [link, ` ${link}\n`, "ab-C_9", " ab-C_9 ", "#ab-C_9"])
    expect(tokenIn(text)).toBe("ab-C_9");
  expect(tokenIn("https://sweetroll.example/campaigns/join#")).toBe("");
  expect(tokenIn("")).toBe("");
});
