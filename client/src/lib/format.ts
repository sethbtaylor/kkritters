import type { Item, StatEffects, StatKey } from '@kk/shared';

export const STAT_LABELS: Record<StatKey, string> = {
  hunger: 'Hunger',
  happiness: 'Happiness',
  health: 'Health',
};

export const CATEGORY_LABELS: Record<Item['category'], string> = {
  food: 'Food',
  toy: 'Toys',
  furniture: 'Furniture',
  decor: 'Walls & Floors',
  clothing: 'Clothing',
};

export function formatCountdown(ms: number) {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Effects an item has for the stat bars, e.g. food effects or a bed's rest effects. */
export function itemEffects(item: Item): StatEffects | undefined {
  if (item.category === 'food' || item.category === 'toy') return item.effects;
  if (item.category === 'furniture') return item.restEffects;
  return undefined;
}

export function effectList(effects: StatEffects | undefined) {
  if (!effects) return [];
  return (Object.entries(effects) as [StatKey, number][]).filter(([, v]) => v).map(([stat, value]) => ({ stat, value }));
}
