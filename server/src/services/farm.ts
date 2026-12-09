import type { FarmNestDTO } from '@kk/shared';
import { prisma, type Tx } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { clock, MINUTE_MS } from '../lib/clock.ts';
import { badRequest, notFound } from '../lib/errors.ts';
import { addItem } from './inventory.ts';

/** The room type farm animals live in. */
export const BARNYARD_ROOM = 'barnyard';

/** Farm animals are furniture with a `farmAnimal` block in items.json. */
export function farmAnimalOf(itemId: string) {
  const item = getGameData().itemsById.get(itemId);
  return item?.category === 'furniture' ? item.farmAnimal : undefined;
}

/**
 * Keeps one nest per farm animal after a room is saved: an animal that stayed put keeps its egg
 * timer, a new or moved one starts a fresh one, and nests with no animal left are removed.
 */
export async function syncNests(db: Tx, roomId: string, placements: { itemId: string; x: number; y: number }[]) {
  const spots = new Set(placements.filter((p) => farmAnimalOf(p.itemId)).map((p) => `${p.x},${p.y}`));
  const existing = await db.farmNest.findMany({ where: { roomId } });
  const kept = new Set<string>();
  const gone: string[] = [];
  for (const nest of existing) {
    const key = `${nest.x},${nest.y}`;
    if (spots.has(key)) kept.add(key);
    else gone.push(nest.id);
  }
  if (gone.length) await db.farmNest.deleteMany({ where: { id: { in: gone } } });
  const now = clock.now();
  const fresh = [...spots].filter((key) => !kept.has(key));
  if (fresh.length) {
    await db.farmNest.createMany({
      data: fresh.map((key) => {
        const [x, y] = key.split(',').map(Number) as [number, number];
        return { roomId, x, y, since: now };
      }),
    });
  }
}

export async function collectEgg(userId: string, roomId: string, x: number, y: number) {
  return prisma.$transaction(async (tx) => {
    const nest = await tx.farmNest.findFirst({ where: { roomId, x, y, room: { userId, roomTypeId: BARNYARD_ROOM } } });
    if (!nest) throw notFound("There's no farm animal there.");
    const placed = await tx.roomPlacement.findMany({ where: { roomId, x, y } });
    const animal = placed.map((p) => farmAnimalOf(p.itemId)).find(Boolean);
    if (!animal) throw notFound("There's no farm animal there.");
    const readyAt = nest.since.getTime() + animal.layMinutes * MINUTE_MS;
    if (clock.now().getTime() < readyAt) {
      throw badRequest("No egg yet. Check back soon!", 'egg_not_ready', { readyAt: new Date(readyAt).toISOString() });
    }
    // Conditional update: a double-tap can't collect the same egg twice.
    const now = clock.now();
    const { count } = await tx.farmNest.updateMany({ where: { id: nest.id, since: nest.since }, data: { since: now } });
    if (count === 0) throw badRequest("No egg yet. Check back soon!", 'egg_not_ready');
    await addItem(tx, userId, animal.eggId, 1);
    return { eggId: animal.eggId, nest: { x, y, since: now.toISOString() } satisfies FarmNestDTO };
  });
}

export function nestsDTO(nests: { x: number; y: number; since: Date }[]): FarmNestDTO[] {
  return nests.map((n) => ({ x: n.x, y: n.y, since: n.since.toISOString() }));
}
