import { describe, expect, it } from 'vitest';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { clock, MINUTE_MS } from '../src/lib/clock.ts';
import { collectEgg } from '../src/services/farm.ts';
import { getHouse, saveRoom } from '../src/services/house.ts';
import { getOwnedQuantity } from '../src/services/inventory.ts';
import { adoptPet } from '../src/services/pets.ts';
import { createPlayer, giveItem } from './helpers.ts';

const HEN = 'furniture.puffhen';
const animal = () => {
  const item = getGameData().itemsById.get(HEN);
  if (item?.category !== 'furniture' || !item.farmAnimal) throw new Error('the Puffhen should be a farm animal');
  return item.farmAnimal;
};
const henAt = (x: number, y = 1) => ({ wallpaperId: null, floorId: null, placements: [{ itemId: HEN, x, y, rotation: 0 }] });

/** A player on the ranch with a Puffhen at (1, 1) in the Barnyard. */
async function rancher() {
  const player = await createPlayer();
  await prisma.user.update({ where: { id: player.id }, data: { homeId: 'ranch' } });
  const room = await prisma.room.create({ data: { userId: player.id, roomTypeId: 'barnyard' } });
  await giveItem(player.id, HEN);
  await saveRoom(player.id, room.id, henAt(1));
  return { player, room };
}

describe('farm animals', () => {
  it('lays an egg after layMinutes, then starts on the next one', async () => {
    const { player, room } = await rancher();
    const { eggId, layMinutes } = animal();

    await expect(collectEgg(player.id, room.id, 1, 1)).rejects.toMatchObject({ code: 'egg_not_ready' });
    clock.advance(layMinutes * MINUTE_MS);
    expect((await collectEgg(player.id, room.id, 1, 1)).eggId).toBe(eggId);
    expect(await getOwnedQuantity(prisma, player.id, eggId)).toBe(1);
    // Collected: the next egg needs the full wait again.
    await expect(collectEgg(player.id, room.id, 1, 1)).rejects.toMatchObject({ code: 'egg_not_ready' });
    clock.advance(layMinutes * MINUTE_MS);
    await collectEgg(player.id, room.id, 1, 1);
    expect(await getOwnedQuantity(prisma, player.id, eggId)).toBe(2);
  });

  it('keeps the egg timer while the animal stays put, and restarts it when moved', async () => {
    const { player, room } = await rancher();
    const { layMinutes } = animal();
    clock.advance(layMinutes * MINUTE_MS);

    const stayed = await saveRoom(player.id, room.id, henAt(1));
    expect(stayed.nests).toEqual([expect.objectContaining({ x: 1, y: 1 })]);
    await collectEgg(player.id, room.id, 1, 1);

    clock.advance(layMinutes * MINUTE_MS);
    const moved = await saveRoom(player.id, room.id, henAt(4));
    expect(moved.nests).toEqual([expect.objectContaining({ x: 4, y: 1 })]);
    await expect(collectEgg(player.id, room.id, 4, 1)).rejects.toMatchObject({ code: 'egg_not_ready' });
    await expect(collectEgg(player.id, room.id, 1, 1)).rejects.toMatchObject({ status: 404 });

    expect((await saveRoom(player.id, room.id, { wallpaperId: null, floorId: null, placements: [] })).nests).toEqual([]);
  });

  it("can't collect eggs from someone else's barnyard", async () => {
    const { room } = await rancher();
    const other = await createPlayer();
    clock.advance(animal().layMinutes * MINUTE_MS);
    await expect(collectEgg(other.id, room.id, 1, 1)).rejects.toMatchObject({ status: 404 });
  });

  it('only lets farm animals live in the Barnyard', async () => {
    const player = await createPlayer();
    const bedroom = (await getHouse(player.id)).rooms[0]!;
    await giveItem(player.id, HEN);
    await expect(saveRoom(player.id, bedroom.id, henAt(0, 0))).rejects.toMatchObject({ code: 'barnyard_only' });
  });

  it("can't adopt a farm animal as a pet", async () => {
    const player = await createPlayer();
    await expect(adoptPet(player.id, { name: 'Fluff', speciesId: 'puffhen', colorId: 'cream' })).rejects.toMatchObject({ code: 'invalid_species' });
  });
});
