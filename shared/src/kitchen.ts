// Shop shifts (pizza, soda): what each customer orders. The server and the browser both make
// the orders from the round's seed, so the server can check every order you served without
// trusting the browser's count.
import type { KitchenMinigame } from './config-schema.ts';

/** Small seeded random generator (same as the match-3 board's). */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Each order gets its own generator, so order 7 is the same whether or not you look at 1-6 first. */
const orderRandom = (seed: number, index: number) => mulberry32((seed ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0);

/** Customer number `index` in this shift: one list of option ids per step. */
export function kitchenOrder(game: Pick<KitchenMinigame, 'steps'>, seed: number, index: number): string[][] {
  const rand = orderRandom(seed, index);
  return game.steps.map((step) => {
    const pool = step.options.map((o) => o.id);
    const count = step.pick === 'one' ? 1 : step.min + Math.floor(rand() * (Math.min(step.max, pool.length) - step.min + 1));
    const picked: string[] = [];
    for (let i = 0; i < count; i++) picked.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]!);
    return picked;
  });
}

/** Which customer (an index into a species list) comes in for order `index`. */
export const kitchenCustomer = (seed: number, index: number, speciesCount: number) =>
  Math.floor(orderRandom(seed ^ 0x5bd1e995, index)() * Math.max(1, speciesCount));

/** Whether what you made matches the order: the same options, in any order you added them. */
export function sameOrder(order: string[][], made: readonly string[]) {
  const want = order.flat();
  if (want.length !== made.length) return false;
  const have = new Set(made);
  return have.size === made.length && want.every((id) => have.has(id));
}

/** How many of the served orders were right. `served[i]` is what customer i got (null = nothing). */
export function countRightOrders(game: Pick<KitchenMinigame, 'steps'>, seed: number, served: readonly (readonly string[] | null)[]) {
  return served.filter((made, i) => made !== null && sameOrder(kitchenOrder(game, seed, i), made)).length;
}
