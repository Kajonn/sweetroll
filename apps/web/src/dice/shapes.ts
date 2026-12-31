import type { PhysicalDieSides } from "@sweetroll/rules/dice";

/** The dice that can be thrown, in the order of the files with their models. */
export const SHAPES: readonly PhysicalDieSides[] = [4, 6, 8, 10, 12, 20];

/** What the models are measured in. */
export const STEPS = 1024;
