import { describe, expect, it } from "vitest";
import { tokenize } from "./tokenizer.ts";

describe("tokenizer", () => {
  it("tokenizes a simple arithmetic expression", () => {
    const r = tokenize("10 + fields.modifier");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tokens).toEqual([
      { kind: "number", value: 10, start: 0 },
      { kind: "operator", op: "+", start: 3 },
      { kind: "id", scope: "fields", id: "modifier", start: 5 },
    ]);
  });

  it("tokenizes static dice notation with keep", () => {
    const r = tokenize("4d6kh3");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tokens).toEqual([
      { kind: "dice", count: 4, sides: 6, keep: { reducer: "keepHighest", count: 3 }, start: 0 },
    ]);
  });

  it("tokenizes d20 with default count 1", () => {
    const r = tokenize("d20");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tokens).toEqual([{ kind: "dice", count: 1, sides: 20, keep: undefined, start: 0 }]);
  });

  it("rejects an unknown bare word", () => {
    const r = tokenize("foo");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.diagnostics[0]!.code).toBe("invalid_syntax");
  });

  it("rejects an unknown scope", () => {
    const r = tokenize("things.modifier");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.diagnostics[0]!.code).toBe("invalid_syntax");
  });

  it("tokenizes round mode words", () => {
    const r = tokenize("round(1.5, down)");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tokens.map((t) => t.kind)).toEqual([
      "function",
      "lparen",
      "number",
      "comma",
      "roundMode",
      "rparen",
    ]);
  });

  it("recognizes booleans, functions, and operators", () => {
    const r = tokenize("fields.ability >= 3 && true");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tokens.map((t) => t.kind)).toEqual(["id", "operator", "number", "operator", "boolean"]);
  });

  it("rejects unescaped control characters in string literals", () => {
    for (let code = 0; code <= 0x1f; code++) {
      const r = tokenize(`"${String.fromCharCode(code)}"`);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.diagnostics[0]!.code).toBe("invalid_syntax");
    }

    const escaped = tokenize(String.raw`"\u0000\t"`);
    expect(escaped.ok).toBe(true);
    if (escaped.ok) expect(escaped.tokens[0]).toEqual({ kind: "string", value: "\0\t", start: 0 });
  });
});
