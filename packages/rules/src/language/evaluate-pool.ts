import type { CustomDie } from "../package/schema/dice.ts";
import type { PoolAst } from "../package/schema/expression.ts";
import type { DieResult } from "./result.ts";
import { budgetExceeded, fail, integer, type Ctx } from "./evaluate-context.ts";
import { poolReducer } from "./pool-reducers/registry.ts";
import type { PoolReducer } from "./pool-reducers/reducer.ts";

// Dice pools: drawing dice, rerolls and explosions, and reducing a pool to a
// number (sum, keep, count successes or symbols).

export function groupId(node: PoolAst, ctx: Ctx): string {
  return node.source.kind === "rolled"
    ? node.source.groupId
    : (node.group?.id ?? `@${ctx.nodeIds.get(node)!}`);
}

type DieSource = { sides: number; custom: CustomDie | undefined };

function drawDie(
  ctx: Ctx,
  { sides, custom }: DieSource,
  groupId: string,
  id: string,
  chainId: string,
  link?: Pick<DieResult, "rerolledFrom" | "explodedFrom">,
): DieResult | undefined {
  if (ctx.dice.length >= ctx.limits.dicePerRoll)
    return budgetExceeded(
      ctx,
      `dice count ${ctx.dice.length + 1} exceeds the ${ctx.limits.dicePerRoll}-die-per-roll limit`,
    );
  const index = Math.max(1, Math.ceil(ctx.draw(id, chainId, sides, groupId) * sides));
  const face = custom?.faces[index - 1];
  const die: DieResult = {
    sides,
    value: face?.value ?? index,
    kept: true,
    id,
    groupId,
    ...link,
    ...(face?.label === undefined ? {} : { faceLabel: face.label }),
    ...(face?.symbols === undefined ? {} : { symbols: face.symbols }),
  };
  ctx.dice.push(die);
  return die;
}

const EXPLOSIONS_PER_DIE = 10;

function drawChains(
  ctx: Ctx,
  id: string,
  count: number,
  source: DieSource,
  reroll: number | undefined,
  explode: number | undefined,
): DieResult[][] | undefined {
  const chains: DieResult[][] = [];
  for (let index = 0; index < count; index++) {
    const chainId = `${id}:${index}`;
    let die = drawDie(ctx, source, id, chainId, chainId);
    if (!die) return undefined;
    if (die.value === reroll) {
      die.kept = false;
      die = drawDie(ctx, source, id, `${chainId}:r`, chainId, { rerolledFrom: chainId });
      if (!die) return undefined;
    }
    const chain = [die];
    for (let extra = 1; extra <= EXPLOSIONS_PER_DIE && die.value === explode; extra++) {
      die = drawDie(ctx, source, id, `${chainId}:e${extra}`, chainId, { explodedFrom: die.id! });
      if (!die) return undefined;
      chain.push(die);
    }
    chains.push(chain);
  }
  return chains;
}

/** Applies the pool's reducer to its die chains; a pool without one sums them. */
function reducePool(
  chains: DieResult[][],
  reducer: PoolReducer | undefined,
  amount: number | string,
  record: boolean,
): number {
  if (reducer?.argument === "symbol") return reducer.reduce(chains.flat(), String(amount));
  const totals = chains.map((chain) => ({ chain, total: chain.reduce((sum, die) => sum + die.value, 0) }));
  if (reducer === undefined) return totals.reduce((sum, value) => sum + value.total, 0);
  return reducer.reduce(totals, Number(amount), record);
}

export function evalPool(node: PoolAst, ctx: Ctx): number | undefined {
  const { source, reducer } = node;
  const id = groupId(node, ctx);
  const operation = reducer?.kind ?? "sum";
  const definition = reducer === undefined ? undefined : poolReducer(reducer.kind);
  const readAmount = (): number | string | undefined => {
    if (reducer === undefined) return 0;
    if ("symbol" in reducer) return reducer.symbol;
    if (definition?.argument !== "amount") return undefined;
    const { label, min, max } = definition.amount;
    return integer(reducer.amount, ctx, label, min, max?.(ctx.limits));
  };
  if (source.kind === "rolled") {
    const prior = ctx.pools.get(id);
    if (!prior) return fail(ctx, `group '${id}' has not been rolled`);
    if (!reducer) return prior.total;
    const amount = readAmount();
    return amount === undefined ? undefined : reducePool(prior.chains, definition, amount, false);
  }

  const count = integer(source.count, ctx, "number of dice", 0);
  if (count === undefined) return undefined;
  const custom =
    source.kind === "custom" ? ctx.bindings.dice?.find((die) => die.id === source.dieId) : undefined;
  if (source.kind === "custom" && !custom) return fail(ctx, `unknown custom die '${source.dieId}'`);
  const sides =
    source.kind === "dice" ? integer(source.sides, ctx, "number of sides", 1) : custom?.faces.length;
  if (sides === undefined) return undefined;
  if (count + ctx.dice.length > ctx.limits.dicePerRoll)
    return budgetExceeded(
      ctx,
      `dice count ${count + ctx.dice.length} exceeds the ${ctx.limits.dicePerRoll}-die-per-roll limit`,
    );
  if (sides > ctx.limits.sidesPerDie)
    return budgetExceeded(ctx, `die sides ${sides} exceed the ${ctx.limits.sidesPerDie}-side-per-die limit`);

  let reroll: number | undefined;
  let explode: number | undefined;
  for (const modifier of node.modifiers) {
    const face = custom
      ? modifier.face
        ? ctx.value(modifier.face)
        : Math.max(...custom.faces.map((face) => face.value))
      : modifier.face
        ? integer(modifier.face, ctx, `${modifier.kind} face`, 1, sides)
        : sides;
    if (
      custom &&
      face !== undefined &&
      (typeof face !== "number" || !custom.faces.some((candidate) => candidate.value === face))
    ) {
      return fail(ctx, `${modifier.kind} face must match a value on '${custom.id}'`);
    }
    if (typeof face !== "number") return undefined;
    if (modifier.kind === "rerollOnce") reroll = face;
    else explode = face;
  }
  const amount = readAmount();
  if (amount === undefined) return undefined;
  const first = ctx.dice.length;
  const chains = drawChains(ctx, id, count, { sides, custom }, reroll, explode);
  if (!chains) return undefined;
  const total = reducePool(chains, definition, amount, true);
  if (node.group) ctx.pools.set(id, { total, chains });
  ctx.breakdown?.groups.push({
    id,
    label: node.group?.label ?? custom?.label ?? "Dice",
    count,
    sides,
    operation,
    total,
    ...(custom && { dieId: custom.id }),
    diceIds: ctx.dice.slice(first).map((die) => die.id!),
    ...(typeof amount === "string"
      ? { symbol: amount }
      : definition?.argument === "amount" && { [definition.parameter]: amount }),
    ...(node.modifiers.length > 0 && { modifiers: node.modifiers.map((modifier) => modifier.kind) }),
  });
  return total;
}
