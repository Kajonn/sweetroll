// The number of the next version, as people who play with it read it: the
// first number for what breaks characters, the second for something new, the
// last for a correction.

export type Step = "patch" | "minor" | "major";

const PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export const isVersionNumber = (text: string): boolean => text.length <= 32 && PATTERN.test(text);

export function nextVersion(latest: string | undefined, step: Step): string {
  if (latest === undefined) return "1.0.0";
  const [major = 0, minor = 0, patch = 0] = latest.split(".").map(Number);
  if (step === "major") return `${major + 1}.0.0`;
  return step === "minor" ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
}
