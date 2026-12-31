import { describe, expect, it } from "vitest";
import { nameIn, namesOfAll, type Person, personName } from "./people.ts";

const person = (userId: string, name: string | null, role: Person["role"] = "player") =>
  ({ userId, name, role }) as Person;

describe("the names of people", () => {
  const people = [
    person("u1", "Sanna", "owner"),
    person("u2", "Mika"),
    person("u3", " Mika "),
    person("u4", null),
  ];

  it("tell people apart who are called the same", () => {
    expect([...namesOfAll(people).values()]).toEqual([
      "Sanna",
      "Mika (1)",
      "Mika (2)",
      "Someone without a name",
    ]);
  });

  it("say who oneself is, and do not know who left", () => {
    const known = { people, you: people[1] as never };
    expect(nameIn(known, "u2")).toBe("You");
    expect(nameIn(known, "u3")).toBe("Mika (2)");
    expect(nameIn(known, "u9")).toBe("Someone without a name");
  });

  it("are never empty", () => {
    expect(personName("  ")).toBe("Someone without a name");
  });
});
