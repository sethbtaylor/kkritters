import { describe, expect, it } from 'vitest';
import type { FurnitureItem } from '@kk/shared';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { clock, MINUTE_MS } from '../src/lib/clock.ts';
import { getHouse, saveRoom } from '../src/services/house.ts';
import { adoptPet, cuddlePet, useFurniture } from '../src/services/pets.ts';
import { createPlayer, giveItem } from './helpers.ts';

const boostItem = () =>
  getGameData().items.find(
    (i): i is FurnitureItem & { activity: { kind: 'boost' } } =>
      i.category === 'furniture' && i.activity?.kind === 'boost' && i.placement === 'floor',
  )!;

async function setup({ place = true } = {}) {
  const player = await createPlayer();
  const { species } = getGameData();
  const pet = await adoptPet(player.id, { name: 'Pal', speciesId: species[0]!.id, colorId: species[0]!.colorIds![0]! });
  const item = boostItem();
  await giveItem(player.id, item.id);
  if (place) {
    const room = (await getHouse(player.id)).rooms[0]!;
    await saveRoom(player.id, room.id, { wallpaperId: null, floorId: null, placements: [{ itemId: item.id, x: 0, y: 0, rotation: 0 }] });
  }
  await prisma.pet.update({ where: { id: pet.id }, data: { happiness: 40, statsUpdatedAt: clock.now() } });
  return { player, pet, item };
}

describe('house activities', () => {
  it('applies the furniture effects and reports the cooldown', async () => {
    const { player, pet, item } = await setup();
    const after = await useFurniture(player.id, pet.id, item.id);
    expect(after.stats.happiness).toBeCloseTo(40 + (item.activity.effects.happiness ?? 0));
    expect(after.activityReadyAt[item.id]).toBeTruthy();
  });

  it('needs the furniture to be placed in the house, not just owned', async () => {
    const { player, pet, item } = await setup({ place: false });
    await expect(useFurniture(player.id, pet.id, item.id)).rejects.toMatchObject({ code: 'not_placed' });
  });

  it('enforces a per-pet cooldown, then allows it again', async () => {
    const { player, pet, item } = await setup();
    await useFurniture(player.id, pet.id, item.id);
    await expect(useFurniture(player.id, pet.id, item.id)).rejects.toMatchObject({ code: 'cooldown' });
    clock.advance(item.activity.cooldownMinutes * MINUTE_MS + 1000);
    await expect(useFurniture(player.id, pet.id, item.id)).resolves.toBeTruthy();
  });

  it('refuses furniture with no activity and other players\' pets', async () => {
    const { player, pet } = await setup();
    const plain = getGameData().items.find((i) => i.category === 'furniture' && !i.activity && !i.restEffects)!;
    await expect(useFurniture(player.id, pet.id, plain.id)).rejects.toMatchObject({ code: 'wrong_item' });
    const stranger = await createPlayer();
    await expect(useFurniture(stranger.id, pet.id, boostItem().id)).rejects.toMatchObject({ status: 404 });
  });

  it('cuddles give a small boost with their own cooldown', async () => {
    const { player, pet } = await setup();
    const { cuddle } = getGameData().config.actions;
    const after = await cuddlePet(player.id, pet.id);
    expect(after.stats.happiness).toBeCloseTo(40 + (cuddle.effects.happiness ?? 0));
    await expect(cuddlePet(player.id, pet.id)).rejects.toMatchObject({ code: 'cooldown' });
  });
});
