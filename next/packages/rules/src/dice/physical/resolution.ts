import { children } from "../../language/ast.ts";
import { containsDice } from "../../language/groups.ts";
import { expressionFunction } from "../../language/functions/registry.ts";
import type { ExpressionAstV1 } from "../../package/schema/expression.ts";
import type { PoolDraw } from "../../language/evaluate.ts";
import { closestPhysicalFace, type Orientation, type PhysicalDieSides } from "./faces.ts";
import { MOST_DICE } from "./launch.ts";

export type PhysicalDie = {
  id: string;
  groupId: string;
  sides: PhysicalDieSides;
};
export type SettledDie = {
  id: string;
  value: number;
  orientation: Orientation;
  position: { x: number; y: number; z: number };
};

function hasFixedDraws(node: ExpressionAstV1): boolean {
  if (
    node.kind === "pool" &&
    (node.source.kind === "custom" ||
      node.modifiers.length ||
      (node.source.kind === "dice" && (containsDice(node.source.count) || containsDice(node.source.sides))))
  )
    return false;
  // A roll that decides which branch runs makes the later draws depend on it.
  const branchesFrom = node.kind === "call" ? expressionFunction(node.function)?.branchesFrom : undefined;
  if (node.kind === "call" && node.arguments.slice(0, branchesFrom ?? 0).some(containsDice)) return false;
  if (node.kind === "binary" && ["&&", "||"].includes(node.operator) && containsDice(node.left)) return false;
  return children(node).every(hasFixedDraws);
}

/** One instance per evaluation. In preview mode draws enumerate the throw.
 * In completion mode each draw must match its original slot exactly. */
export class PhysicalDraws {
  readonly dice: PhysicalDie[] = [];
  private valid = true;
  private readonly expected: PhysicalDie[] | undefined;
  private readonly values: number[] | undefined;

  constructor(expected?: PhysicalDie[], values?: number[]) {
    this.expected = expected;
    this.values = values;
  }

  checkExpression(ast: ExpressionAstV1) {
    this.valid &&= hasFixedDraws(ast);
  }

  get supported() {
    return this.valid;
  }

  get complete() {
    const { length } = this.dice;
    const isWhole = this.expected ? length === this.expected.length : length > 0 && length <= MOST_DICE;
    return this.valid && isWhole;
  }

  readonly draw: PoolDraw = (id, _chain, sides, groupId) => {
    const index = this.dice.length;
    if (![4, 6, 8, 10, 12, 20].includes(sides)) this.valid = false;
    this.dice.push({ id, sides: sides as PhysicalDieSides, groupId });
    if (!this.expected) return 0.5;
    const slot = this.expected[index];
    const value = this.values?.[index];
    if (!slot || slot.id !== id || slot.groupId !== groupId || slot.sides !== sides || value === undefined) {
      this.valid = false;
      return 0.5;
    }
    return (value - 0.5) / sides;
  };
}

export function settledValues(dice: PhysicalDie[], settled: SettledDie[]): number[] | null {
  if (dice.length !== settled.length) return null;
  for (const [i, die] of dice.entries()) {
    const pose = settled[i]!;
    if (
      pose.id !== die.id ||
      !Number.isInteger(pose.value) ||
      !Object.values(pose.position).every(Number.isFinite) ||
      closestPhysicalFace(die.sides, pose.orientation) !== pose.value
    )
      return null;
  }
  return settled.map((d) => d.value);
}
