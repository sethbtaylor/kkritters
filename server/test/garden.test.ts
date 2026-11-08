import { describe, expect, it } from 'vitest';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { clock, MINUTE_MS } from '../src/lib/clock.ts';
import { harvestCrop, plantCrop } from '../src/services/garden.ts';
import { getHouse, saveRoom } from '../src/services/house.ts';
import { getOwnedQuantity } from '../src/services/inventory.ts';
import { adoptPet, careForPet } from '../src/services/pets.ts';
import { createPlayer, giveItem } from './helpers.ts';

const PATCH = 'furniture.garden_patch';
const SEED = 'food.carrot_seeds';
const seed = () => {
  const item = getGameData().itemsById.get(SEED)!;
  if (item.category !== 'food' || !item.growMinutes || !item.produceId) throw new Error('carrot seeds should be a seed');
  return { growMinutes: item.growMinutes, produceId: item.produceId };
};

/** A player with a Garden that has one patch at (1, 1) and some seeds. */
async function gardener(seeds = 2) {
  const player = await createPlayer();
  await prisma.user.update({ where: { id: player.id }, data: { homeId: 'cottage' } }); // a home with a Garden
  const room = await prisma.room.create({ data: { userId: player.id, roomTypeId: 'garden' } });
  await giveItem(player.id, PATCH);
  await giveItem(player.id, SEED, seeds);
  await saveRoom(player.id, room.id, { wallpaperId: null, floorId: null, placements: [{ itemId: PATCH, x: 1, y: 1, rotation: 0 }] });
  return { player, room };
}

describe('garden', () => {
  it('plants a seed, then harvests the produce once it has grown', async () => {
    const { player, room } = await gardener();
    const { produceId, growMinutes } = seed();
    const produceBefore = await getOwnedQuantity(prisma, player.id, produceId);

    await plantCrop(player.id, room.id, 1, 1, SEED);
    expect(await getOwnedQuantity(prisma, player.id, SEED)).toBe(1);
    await expect(harvestCrop(player.id, room.id, 1, 1)).rejects.toMatchObject({ code: 'crop_growing' });

    clock.advance(growMinutes * MINUTE_MS);
    expect(await harvestCrop(player.id, room.id, 1, 1)).toEqual({ produceId });
    expect(await getOwnedQuantity(prisma, player.id, produceId)).toBe(produceBefore + 1);
    // The patch is empty again.
    await expect(harvestCrop(player.id, room.id, 1, 1)).rejects.toMatchObject({ status: 404 });
  });

  it('refuses to plant twice in one patch, without using up the seed', async () => {
    const { player, room } = await gardener();
    await plantCrop(player.id, room.id, 1, 1, SEED);
    await expect(plantCrop(player.id, room.id, 1, 1, SEED)).rejects.toMatchObject({ code: 'already_planted' });
    expect(await getOwnedQuantity(prisma, player.id, SEED)).toBe(1);
  });

  it('only plants seeds the player owns, in a patch', async () => {
    const { player, room } = await gardener(0);
    await expect(plantCrop(player.id, room.id, 1, 1, SEED)).rejects.toMatchObject({ status: 400 });
    await giveItem(player.id, SEED);
    await expect(plantCrop(player.id, room.id, 5, 4, SEED)).rejects.toMatchObject({ code: 'no_garden_plot' });
    await expect(plantCrop(player.id, room.id, 1, 1, 'food.carrot_puff')).rejects.toMatchObject({ code: 'not_a_seed' });
  });

  it("can't plant or harvest in someone else's garden", async () => {
    const { player, room } = await gardener();
    const other = await createPlayer();
    await giveItem(other.id, SEED);
    await expect(plantCrop(other.id, room.id, 1, 1, SEED)).rejects.toMatchObject({ status: 404 });

    await plantCrop(player.id, room.id, 1, 1, SEED);
    clock.advance(seed().growMinutes * MINUTE_MS);
    await expect(harvestCrop(other.id, room.id, 1, 1)).rejects.toMatchObject({ status: 404 });
  });

  it('clears a crop when its patch is moved, and keeps it when the patch stays', async () => {
    const { player, room } = await gardener();
    await plantCrop(player.id, room.id, 1, 1, SEED);
    const at = (x: number) => ({ wallpaperId: null, floorId: null, placements: [{ itemId: PATCH, x, y: 1, rotation: 0 }] });

    expect((await saveRoom(player.id, room.id, at(1))).crops).toHaveLength(1);
    expect((await saveRoom(player.id, room.id, at(4))).crops).toHaveLength(0);
  });

  it('only allows garden patches in the Garden', async () => {
    const player = await createPlayer();
    const bedroom = (await getHouse(player.id)).rooms[0]!;
    await giveItem(player.id, PATCH);
    await expect(
      saveRoom(player.id, bedroom.id, { wallpaperId: null, floorId: null, placements: [{ itemId: PATCH, x: 0, y: 0, rotation: 0 }] }),
    ).rejects.toMatchObject({ code: 'garden_only' });
  });

  it("won't feed seeds to a pet", async () => {
    const player = await createPlayer();
    const { species } = getGameData();
    const pet = await adoptPet(player.id, { name: 'Sprout', speciesId: species[0]!.id, colorId: species[0]!.colorIds![0]! });
    await giveItem(player.id, SEED);
    await expect(careForPet(player.id, pet.id, 'feed', SEED)).rejects.toMatchObject({ code: 'wrong_item' });
  });
});
