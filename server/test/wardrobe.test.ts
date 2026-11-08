import { describe, expect, it } from 'vitest';
import type { ClothingItem } from '@kk/shared';
import { getGameData } from '../src/gameData.ts';
import { adoptPet } from '../src/services/pets.ts';
import { takeOff, wearItem } from '../src/services/wardrobe.ts';
import { prisma } from '../src/db.ts';
import { getHouse, saveRoom } from '../src/services/house.ts';
import { createPlayer, giveItem, placeCloset } from './helpers.ts';

const clothing = (slot: ClothingItem['slot']) =>
  getGameData().items.filter((i): i is ClothingItem => i.category === 'clothing' && i.slot === slot);

async function playerWithPets(count = 1, { closet = true } = {}) {
  const player = await createPlayer();
  if (closet) await placeCloset(player.id);
  const { species, colors } = getGameData();
  const pets = [];
  for (let i = 0; i < count; i++) {
    pets.push(await adoptPet(player.id, { name: `Pal${i}`, speciesId: species[0]!.id, colorId: species[0]!.colorIds?.[0] ?? colors[0]!.id }));
  }
  return { player, pets };
}

describe('wardrobe', () => {
  it('puts clothing in the right slot and swaps items in the same slot', async () => {
    const { player, pets } = await playerWithPets();
    const [hatA, hatB] = clothing('hat');
    await giveItem(player.id, hatA!.id);
    await giveItem(player.id, hatB!.id);

    expect((await wearItem(player.id, pets[0]!.id, hatA!.id)).outfit).toEqual({ hat: hatA!.id });
    expect((await wearItem(player.id, pets[0]!.id, hatB!.id)).outfit).toEqual({ hat: hatB!.id });
    expect((await takeOff(player.id, pets[0]!.id, 'hat')).outfit).toEqual({});
  });

  it('refuses clothing the player does not own, or that another pet is already wearing', async () => {
    const { player, pets } = await playerWithPets(2);
    const [shirt] = clothing('shirt');
    await expect(wearItem(player.id, pets[0]!.id, shirt!.id)).rejects.toMatchObject({ code: 'item_not_available' });

    await giveItem(player.id, shirt!.id);
    await wearItem(player.id, pets[0]!.id, shirt!.id);
    await expect(wearItem(player.id, pets[1]!.id, shirt!.id)).rejects.toMatchObject({ code: 'item_not_available' });

    // Re-wearing the same item on the same pet is fine.
    await expect(wearItem(player.id, pets[0]!.id, shirt!.id)).resolves.toBeTruthy();
  });

  it('refuses things that are not clothing and pets that are not yours', async () => {
    const { player, pets } = await playerWithPets();
    const food = getGameData().items.find((i) => i.category === 'food')!;
    await giveItem(player.id, food.id);
    await expect(wearItem(player.id, pets[0]!.id, food.id)).rejects.toMatchObject({ code: 'wrong_item' });

    const stranger = await createPlayer();
    const [shoes] = clothing('shoes');
    await giveItem(stranger.id, shoes!.id);
    await expect(wearItem(stranger.id, pets[0]!.id, shoes!.id)).rejects.toMatchObject({ status: 404 });
  });
});

describe('closets', () => {
  it('ships closets as buyable furniture', () => {
    const closets = getGameData().items.filter((i) => i.category === 'furniture' && i.closet);
    expect(closets.length).toBeGreaterThanOrEqual(2);
    expect(closets.every((c) => c.buyable && c.price > 0)).toBe(true);
  });

  it('needs a placed closet to put clothes on, but taking them off always works', async () => {
    const { player, pets } = await playerWithPets(1, { closet: false });
    const [hat] = clothing('hat');
    await giveItem(player.id, hat!.id);
    await expect(wearItem(player.id, pets[0]!.id, hat!.id)).rejects.toMatchObject({ code: 'no_closet' });

    // Owning a closet isn't enough; it has to be in the house.
    await giveItem(player.id, 'furniture.blossom_closet');
    await expect(wearItem(player.id, pets[0]!.id, hat!.id)).rejects.toMatchObject({ code: 'no_closet' });

    const room = await placeCloset(player.id, 'furniture.blossom_closet');
    expect((await wearItem(player.id, pets[0]!.id, hat!.id)).outfit).toEqual({ hat: hat!.id });

    // Packing the closet away again: the hat stays on and can still come off.
    await saveRoom(player.id, room.id, { wallpaperId: null, floorId: null, placements: [] });
    expect((await getHouse(player.id)).rooms[0]!.placements).toEqual([]);
    expect((await takeOff(player.id, pets[0]!.id, 'hat')).outfit).toEqual({});
    await expect(wearItem(player.id, pets[0]!.id, hat!.id)).rejects.toMatchObject({ code: 'no_closet' });
  });

  it("doesn't count a closet left in a home you moved out of", async () => {
    const { player, pets } = await playerWithPets(1, { closet: false });
    const [shoes] = clothing('shoes');
    await giveItem(player.id, shoes!.id);
    // A closet in a room that isn't part of the apartment (e.g. an old home's garden).
    const other = await prisma.room.create({ data: { userId: player.id, roomTypeId: 'garden' } });
    await prisma.roomPlacement.create({ data: { roomId: other.id, itemId: 'furniture.birch_closet', x: 0, y: 0, rotation: 0 } });
    await expect(wearItem(player.id, pets[0]!.id, shoes!.id)).rejects.toMatchObject({ code: 'no_closet' });
  });
});
