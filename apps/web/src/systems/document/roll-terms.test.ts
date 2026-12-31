import { describe, expect, it } from "vitest";
import { groupsOf, readCondition, readRoll, type Term, writeCondition, writeRoll } from "./roll-terms.ts";

const d20 = { kind: "dice", count: 1, die: { sides: 20 }, counted: { kind: "sum" } } as const;

describe("a roll as a list", () => {
  it.each<[string, Term[]]>([
    ["d20", [d20]],
    [
      "2d6 + fields.move - 1",
      [
        { ...d20, count: 2, die: { sides: 6 } },
        { kind: "value", source: "fields.move", times: 1 },
        { kind: "number", value: -1 },
      ],
    ],
    ["2d20kh1", [{ ...d20, count: 2, counted: { kind: "keepHighest", amount: 1 } }]],
    [
      "d20 - (fields.might + fields.health.max * 2)",
      [
        d20,
        { kind: "value", less: true, source: "fields.might", times: 1 },
        { kind: "value", less: true, source: "fields.health.max", times: 2 },
      ],
    ],
    [
      'countSuccesses(group("base", "Base dice", explode(rerollOnce(dice(fields.might + 1, 6), 1), 6)), 5)',
      [
        {
          kind: "dice",
          count: "fields.might + 1",
          die: { sides: 6 },
          reroll: 1,
          explode: 6,
          counted: { kind: "countAtLeast", amount: 5 },
          group: { id: "base", label: "Base dice" },
        },
      ],
    ],
    [
      'countSymbol(explode(dice(3, "boost")), "hit") + if(inputs.edge, 1, 0)',
      [
        {
          kind: "dice",
          count: 3,
          die: { dieId: "boost" },
          explode: "highest",
          counted: { kind: "countSymbol", symbol: "hit" },
        },
        { kind: "bonus", when: "inputs.edge", amount: 1 },
      ],
    ],
    [
      "d20 - if(fields.weary && inputs.edge, -2, 0) + if(inputs.edge, 1, 2)",
      [
        d20,
        { kind: "bonus", less: true, when: "fields.weary && inputs.edge", amount: -2 },
        { kind: "formula", source: "if(inputs.edge, 1, 2)" },
      ],
    ],
  ])("reads and writes %s", (source, terms) => {
    expect(readRoll(source)).toEqual(terms);
    const written = writeRoll(terms);
    expect(readRoll(written)).toEqual(terms);
  });

  it("writes what people would write", () => {
    const dice = (source: string) => writeRoll(readRoll(source) ?? []);
    expect(dice("adv(d20) + 2")).toBe("2d20kh1 + 2");
    expect(dice("dice(1, 20) + fields.a * 2")).toBe("d20 + fields.a * 2");
    expect(dice("-(fields.a) + d6")).toBe("-fields.a + d6");
    expect(dice("d6 - max(fields.a, 1)")).toBe("d6 - (max(fields.a, 1))");
    expect(writeRoll([])).toBe("0");
  });

  it("says when a formula cannot be read", () => {
    expect(readRoll("d20 +")).toBeUndefined();
  });

  it("knows the named dice", () => {
    const source =
      'if(inputs.x, group("a", "A", dice(2, 6)), group("a", "A", dice(3, 6))) + group("f", "Fate", dice(4, "fudge"))';
    expect(groupsOf(source)).toEqual([
      { id: "a", label: "A", standard: true, sides: 6, modifiers: [] },
      { id: "f", label: "Fate", standard: false, sides: 1000, modifiers: [] },
    ]);
    expect(groupsOf("d20 +")).toEqual([]);
  });
});

it.each([
  ["roll.total >= 10", { kind: "atLeast", amount: 10 }],
  ["roll.total <= fields.skill", { kind: "atMost", amount: "fields.skill" }],
  ["roll.total == 1", { kind: "exactly", amount: 1 }],
  ["true", { kind: "otherwise" }],
  ["roll.total >= 1 && fields.a > 0", { kind: "formula", source: "roll.total >= 1 && fields.a > 0" }],
] as const)("reads when an outcome applies: %s", (source, condition) => {
  expect(readCondition(source)).toEqual(condition);
  expect(writeCondition(condition)).toBe(source);
});
