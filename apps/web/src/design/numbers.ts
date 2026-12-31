/** The number someone typed, with a comma or a point, or null when it is none. */
export function readNumber(typed: string): number | null {
  const text = typed.trim().replace(",", ".").replace("\u2212", "-");
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(text)) return null;
  return Number(text);
}
