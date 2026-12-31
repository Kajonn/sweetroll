import {
  customDiceDocument,
  customDiceFixtures,
  dynamicPoolDocument,
  dynamicPoolFixtures,
  movesDocument,
  namedDicePoolDocument,
} from "@sweetroll/rules/fixtures";
import type { SystemDocumentV1 } from "@sweetroll/rules/schema";

// Systems that use dice in every way that rules can.

export type Rules = {
  readonly name: string;
  readonly document: SystemDocumentV1;
  readonly action: string;
  /** How the builder says what is rolled. */
  readonly says: RegExp;
  /** What the result has besides its total. */
  readonly shows: RegExp;
};
const [fudge, symbols] = customDiceFixtures;
const [doubles, difficulty, step, keep] = dynamicPoolFixtures;
const pool = (fixture: (typeof dynamicPoolFixtures)[number], says: RegExp, shows: RegExp): Rules => ({
  name: fixture.name,
  document: dynamicPoolDocument(fixture),
  action: fixture.label,
  says,
  shows,
});

/** One system for each way in which rules can use dice. */
export const EACH_DICE: readonly Rules[] = [
  {
    name: "dice with faces of their own",
    document: customDiceDocument(fudge!),
    action: fudge!.action,
    says: /4 × Compass die/,
    shows: /Against|Still|With/,
  },
  {
    name: "dice with symbols",
    document: customDiceDocument(symbols!),
    action: symbols!.action,
    says: /Signal/,
    shows: /Spark|Haze|Echo/,
  },
  pool(doubles, /Percentile/, /Percentile/),
  pool(difficulty, /Pool size/, /Signal/),
  pool(step, /Trait die/, /Trait[\s\S]*Wild/),
  pool(keep, /Pool size/, /Blades/),
  {
    name: "outcomes with names",
    document: movesDocument(),
    action: "Make Move",
    says: /2d6/,
    shows: /Strong hit|Weak hit|Miss/,
  },
  {
    name: "a pool of named dice",
    document: namedDicePoolDocument(),
    action: "Test Pool",
    says: /Attribute/,
    shows: /Attribute[\s\S]*Skill/,
  },
];
