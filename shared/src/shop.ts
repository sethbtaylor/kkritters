import type { ThemePack } from './config-schema.ts';

export interface PackQuote {
  /** Pieces the player doesn't own yet: buying the set gives one of each. */
  missing: string[];
  /** What the missing pieces cost one at a time. */
  fullPrice: number;
  /** What the set costs right now. */
  price: number;
}

/**
 * The price of a theme set for one player: only the pieces they don't own, with the set discount.
 * The server charges this; the shop screen uses it only to show the price.
 */
export function quotePack(pack: ThemePack, priceOf: (itemId: string) => number, owns: (itemId: string) => boolean): PackQuote {
  const missing = pack.itemIds.filter((id) => !owns(id));
  const fullPrice = missing.reduce((sum, id) => sum + priceOf(id), 0);
  const price = Math.round((fullPrice * (100 - pack.discountPercent)) / 100);
  return { missing, fullPrice, price };
}
