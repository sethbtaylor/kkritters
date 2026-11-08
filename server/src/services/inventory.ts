import type { InventoryEntryDTO } from '@kk/shared';
import type { Db, Tx } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { badRequest } from '../lib/errors.ts';

/** Adds items and returns the new total owned. */
export async function addItem(tx: Tx, userId: string, itemId: string, quantity: number) {
  const row = await tx.inventoryItem.upsert({
    where: { userId_itemId: { userId, itemId } },
    create: { userId, itemId, quantity },
    update: { quantity: { increment: quantity } },
  });
  return row.quantity;
}

/** Removes items, failing if the player doesn't own enough. */
export async function removeItem(tx: Tx, userId: string, itemId: string, quantity: number) {
  const { count } = await tx.inventoryItem.updateMany({
    where: { userId, itemId, quantity: { gte: quantity } },
    data: { quantity: { decrement: quantity } },
  });
  if (count === 0) throw badRequest("You don't have that item.", 'item_not_owned');
  await tx.inventoryItem.deleteMany({ where: { userId, itemId, quantity: { lte: 0 } } });
}

export async function getOwnedQuantity(db: Db, userId: string, itemId: string) {
  const row = await db.inventoryItem.findUnique({ where: { userId_itemId: { userId, itemId } } });
  return row?.quantity ?? 0;
}

export async function requireOwned(db: Db, userId: string, itemId: string) {
  if ((await getOwnedQuantity(db, userId, itemId)) < 1) {
    throw badRequest("You don't have that item.", 'item_not_owned');
  }
}

export interface InUseExclusions {
  /** Ignore this room's saved furniture and decor (it's being replaced). */
  roomId?: string;
  /** Ignore what this pet wears in this slot (it's being swapped). */
  petSlot?: { petId: string; slot: string };
}

/**
 * How many of each item are tied up: placed in a room, applied as wallpaper/floor, or worn.
 * Items in use stay in the inventory, so nothing can be duplicated; anything that spends
 * or gives away an item must check owned - inUse.
 */
export async function inUseCounts(db: Db, userId: string, exclude: InUseExclusions = {}) {
  const counts = new Map<string, number>();
  const bump = (itemId: string | null, by = 1) => {
    if (itemId) counts.set(itemId, (counts.get(itemId) ?? 0) + by);
  };

  const placements = await db.roomPlacement.groupBy({
    by: ['itemId'],
    where: { room: { userId, ...(exclude.roomId ? { id: { not: exclude.roomId } } : {}) } },
    _count: { _all: true },
  });
  for (const p of placements) bump(p.itemId, p._count._all);

  const rooms = await db.room.findMany({ where: { userId }, select: { id: true, wallpaperId: true, floorId: true } });
  for (const room of rooms) {
    if (room.id === exclude.roomId) continue;
    bump(room.wallpaperId);
    bump(room.floorId);
  }

  const worn = await db.petEquipment.findMany({ where: { pet: { ownerId: userId } } });
  for (const w of worn) {
    if (exclude.petSlot && w.petId === exclude.petSlot.petId && w.slot === exclude.petSlot.slot) continue;
    bump(w.itemId);
  }
  return counts;
}

/** Fails unless the player has at least `needed` copies that aren't already in use. */
export async function requireAvailable(
  db: Db,
  userId: string,
  needed: Map<string, number>,
  exclude: InUseExclusions = {},
) {
  if (needed.size === 0) return;
  const inUse = await inUseCounts(db, userId, exclude);
  const owned = await db.inventoryItem.findMany({ where: { userId, itemId: { in: [...needed.keys()] } } });
  const ownedById = new Map(owned.map((o) => [o.itemId, o.quantity]));
  for (const [itemId, count] of needed) {
    const free = (ownedById.get(itemId) ?? 0) - (inUse.get(itemId) ?? 0);
    if (free < count) {
      const name = getGameData().itemsById.get(itemId)?.name ?? itemId;
      throw badRequest(
        free <= 0 ? `You don't have a spare ${name}.` : `You only have ${free} spare ${name}.`,
        'item_not_available',
      );
    }
  }
}

export async function listInventory(db: Db, userId: string): Promise<InventoryEntryDTO[]> {
  const rows = await db.inventoryItem.findMany({
    where: { userId, quantity: { gt: 0 } },
    orderBy: { itemId: 'asc' },
  });
  const inUse = await inUseCounts(db, userId);
  return rows.map(({ itemId, quantity }) => ({ itemId, quantity, inUse: inUse.get(itemId) ?? 0 }));
}
