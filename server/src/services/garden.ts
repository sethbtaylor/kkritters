import type { GardenCropDTO } from '@kk/shared';
import { prisma } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { clock, MINUTE_MS } from '../lib/clock.ts';
import { badRequest, conflict, notFound } from '../lib/errors.ts';
import { addItem, removeItem } from './inventory.ts';

/** The room type that can hold garden patches. */
export const GARDEN_ROOM = 'garden';

/** Garden patches are furniture flagged `gardenPlot` in items.json. */
export function isGardenPlot(itemId: string) {
  const item = getGameData().itemsById.get(itemId);
  return item?.category === 'furniture' && !!item.gardenPlot;
}

/** A seed is a food item with `growMinutes` and `produceId` (checked at boot). */
function seedOf(itemId: string) {
  const item = getGameData().itemsById.get(itemId);
  return item?.category === 'food' && item.growMinutes && item.produceId
    ? { growMinutes: item.growMinutes, produceId: item.produceId }
    : undefined;
}

export async function plantCrop(userId: string, roomId: string, x: number, y: number, seedId: string) {
  if (!seedOf(seedId)) throw badRequest('Choose a seed to plant.', 'not_a_seed');
  return prisma.$transaction(async (tx) => {
    const room = await tx.room.findFirst({ where: { id: roomId, userId } });
    if (!room || room.roomTypeId !== GARDEN_ROOM) throw notFound('That garden is not yours.');
    const placed = await tx.roomPlacement.findMany({ where: { roomId, x, y } });
    if (!placed.some((p) => isGardenPlot(p.itemId))) throw badRequest('Plant seeds in a garden patch.', 'no_garden_plot');
    const existing = await tx.gardenCrop.findUnique({ where: { roomId_x_y: { roomId, x, y } } });
    if (existing) throw conflict('Something is already growing here.', 'already_planted');
    await removeItem(tx, userId, seedId, 1);
    return tx.gardenCrop.create({ data: { roomId, x, y, seedId, plantedAt: clock.now() } });
  });
}

export async function harvestCrop(userId: string, roomId: string, x: number, y: number) {
  return prisma.$transaction(async (tx) => {
    const crop = await tx.gardenCrop.findFirst({ where: { roomId, x, y, room: { userId, roomTypeId: GARDEN_ROOM } } });
    if (!crop) throw notFound('There is nothing growing here.');
    const seed = seedOf(crop.seedId);
    if (!seed) throw badRequest('This crop cannot be harvested.', 'bad_crop');
    const readyAt = crop.plantedAt.getTime() + seed.growMinutes * MINUTE_MS;
    if (clock.now().getTime() < readyAt) throw badRequest('This crop is still growing.', 'crop_growing', { readyAt: new Date(readyAt).toISOString() });
    // Conditional delete: a double-tap can't harvest the same crop twice.
    const { count } = await tx.gardenCrop.deleteMany({ where: { id: crop.id } });
    if (count === 0) throw notFound('There is nothing growing here.');
    await addItem(tx, userId, seed.produceId, 1);
    return { produceId: seed.produceId };
  });
}

export function cropsDTO(crops: { x: number; y: number; seedId: string; plantedAt: Date }[]): GardenCropDTO[] {
  return crops.map((c) => ({ x: c.x, y: c.y, seedId: c.seedId, plantedAt: c.plantedAt.toISOString() }));
}
