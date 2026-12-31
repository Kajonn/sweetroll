import { describe, expect, it } from "vitest";
import { type Draft, draftOf, readDraft, type Shape, valueText } from "./values.ts";

const options = [
  { id: "river", label: "River speech" },
  { id: "hill", label: "Hill speech" },
];
const shape = (kind: Shape["kind"], more: Partial<Shape> = {}): Shape => ({ label: "Value", kind, ...more });

describe("a value in words", () => {
  it.each([
    [1234.5, "1,234.5"],
    [0, "0"],
    [true, "Yes"],
    [false, "No"],
    ["river", "River speech"],
    [["river", "hill"], "River speech, Hill speech"],
    // An option that newer rules took away.
    ["sea", "sea"],
    ["", "–"],
    [[], "–"],
    [null, "–"],
  ])("%j is %s", (value, text) => {
    expect(valueText({ options }, value)).toBe(text);
  });
});

describe("what someone typed", () => {
  const might = shape("integer", { min: 0, max: 9, step: 1 });
  it.each<[string, Shape, Draft, unknown]>([
    ["a whole number", might, " 7 ", { value: 7 }],
    ["no number", might, "", { error: "Type a whole number." }],
    ["a part of a whole number", might, "2.5", { error: "Type a whole number." }],
    ["words for a number", shape("decimal"), "two", { error: "Type a number." }],
    ["too little", might, "-1", { error: "At least 0." }],
    ["too much", might, "10", { error: "At most 9." }],
    ["a step of a tenth", shape("decimal", { min: 0, step: 0.1 }), "0.3", { value: 0.3 }],
    [
      "a number between two steps",
      shape("integer", { min: 1, step: 2 }),
      "4",
      { error: "In steps of 2, from 1." },
    ],
    ["a text", shape("text"), "Mill Lane", { value: "Mill Lane" }],
    ["an empty text", shape("text"), "", { value: "" }],
    ["a needed text without letters", shape("text", { required: true }), "  ", { error: "This is needed." }],
    ["a short text", shape("text", { minLength: 3 }), "ab", { error: "At least 3 characters." }],
    ["a long text", shape("text", { maxLength: 3 }), "abcd", { error: "At most 3 characters." }],
    ["no choice", shape("singleChoice", { options }), "", { value: null }],
    ["a choice", shape("singleChoice", { options }), "hill", { value: "hill" }],
    ["a check mark", shape("boolean"), true, { value: true }],
    ["several choices", shape("multiChoice", { options }), ["hill"], { value: ["hill"] }],
    ["none of several", shape("multiChoice", { options, required: true }), [], { error: "This is needed." }],
  ])("%s", (_, of, draft, read) => {
    expect(readDraft(of, draft)).toEqual(read);
  });

  it("starts with the value as it is", () => {
    expect(draftOf({ kind: "decimal" }, 1234.5)).toBe("1234.5");
    expect(draftOf({ kind: "singleChoice" }, null)).toBe("");
    expect(draftOf({ kind: "boolean" }, undefined)).toBe(false);
    expect(draftOf({ kind: "multiChoice" }, ["hill"])).toEqual(["hill"]);
  });
});
