import { quotePack, type BuyPackResponse, type BuyResponse } from '@kk/shared';
import { prisma } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { badRequest, notFound } from '../lib/errors.ts';
import { addItem } from './inventory.ts';
import { debit } from './wallet.ts';

/** Buys `quantity` of an item at the price in items.json. The client never sends a price. */
export async function buyItem(userId: string, itemId: string, quantity: number): Promise<BuyResponse> {
  const { config, itemsById } = getGameData();
  const item = itemsById.get(itemId);
  if (!item || !item.buyable || item.retired) throw notFound("That item isn't for sale.", 'not_for_sale');
  if (!Number.isInteger(quantity) || quantity < 1) throw badRequest('Pick how many to buy.', 'invalid_quantity');
  if (quantity > config.shop.maxQuantityPerPurchase) {
    throw badRequest(`You can buy at most ${config.shop.maxQuantityPerPurchase} at a time.`, 'invalid_quantity');
  }

  const total = item.price * quantity;
  return prisma.$transaction(async (tx) => {
    const coins =
      total > 0
        ? await debit(tx, userId, total, 'shop:buy', `${item.id}x${quantity}`)
        : (await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { coins: true } })).coins;
    const owned = await addItem(tx, userId, item.id, quantity);
    return { coins, itemId: item.id, quantity: owned };
  });
}

/**
 * Buys a whole theme set (themes.json): one of each piece the player doesn't own yet,
 * at the set discount. Pieces they already have are skipped and not charged for.
 */
export async function buyThemePack(userId: string, packId: string): Promise<BuyPackResponse> {
  const { themesById, itemsById } = getGameData();
  const pack = themesById.get(packId);
  if (!pack) throw notFound("That set isn't for sale.", 'not_for_sale');

  return prisma.$transaction(async (tx) => {
    const ownedRows = await tx.inventoryItem.findMany({
      where: { userId, itemId: { in: pack.itemIds }, quantity: { gt: 0 } },
      select: { itemId: true },
    });
    const owned = new Set(ownedRows.map((r) => r.itemId));
    const quote = quotePack(pack, (id) => itemsById.get(id)?.price ?? 0, (id) => owned.has(id));
    if (!quote.missing.length) throw badRequest('You already have every piece in this set!', 'already_owned');

    const coins =
      quote.price > 0
        ? await debit(tx, userId, quote.price, 'shop:pack', `${pack.id}:${quote.missing.join(',')}`)
        : (await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { coins: true } })).coins;
    const items = [];
    for (const itemId of quote.missing) items.push({ itemId, quantity: await addItem(tx, userId, itemId, 1) });
    return { coins, packId: pack.id, paid: quote.price, items };
  });
}
