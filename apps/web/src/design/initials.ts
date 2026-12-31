/** Two or three signs that stand for a name where there is no picture: RG for Rowan the Grey, G2 for Goblin 2. */
export function initials(name: string): string {
  const words = name.split(/\s+/).filter((word) => word !== "");
  const [first = "", last = ""] = [words[0], words.length > 1 ? words.at(-1) : ""];
  return (letter(first) + (/^\d+$/.test(last) ? last.slice(0, 2) : letter(last))).toUpperCase();
}

const letter = (word: string) => [...word][0] ?? "";
