import { describe, expect, it } from 'vitest';
import type { FoodItem, FurnitureItem, ToyItem } from '@kk/shared';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { clock, HOUR_MS, MINUTE_MS } from '../src/lib/clock.ts';
import { getOwnedQuantity } from '../src/services/inventory.ts';
import { adoptPet, careForPet, getPet } from '../src/services/pets.ts';
import { createPlayer, giveItem } from './helpers.ts';

const items = () => getGameData().items;
const food = () => items().find((i): i is FoodItem => i.category === 'food')!;
const toy = () => items().find((i): i is ToyItem => i.category === 'toy')!;
const bed = () => items().find((i): i is FurnitureItem => i.category === 'furniture' && !!i.restEffects)!;
const notBed = () => items().find((i): i is FurnitureItem => i.category === 'furniture' && !i.restEffects)!;

async function playerWithPet() {
  const player = await createPlayer();
  const { species, colors } = getGameData();
  const pet = await adoptPet(player.id, { name: 'Biscuit', speciesId: species[0]!.id, colorId: colors[0]!.id });
  return { player, pet };
}

/** Sets a pet's stored stats as of right now. */
async function setStats(petId: string, stats: { hunger?: number; happiness?: number; health?: number }) {
  await prisma.pet.update({ where: { id: petId }, data: { ...stats, statsUpdatedAt: clock.now() } });
}

describe('adopting', () => {
  it('creates a pet with starting stats', async () => {
    const { pet } = await playerWithPet();
    const start = getGameData().config.stats.startValue;
    expect(pet.stats).toEqual({ hunger: start, happiness: start, health: start });
  });

  it('rejects unknown species and colors', async () => {
    const player = await createPlayer();
    const { species, colors } = getGameData();
    await expect(
      adoptPet(player.id, { name: 'X', speciesId: 'dragon', colorId: colors[0]!.id }),
    ).rejects.toMatchObject({ code: 'invalid_species' });
    await expect(
      adoptPet(player.id, { name: 'X', speciesId: species[0]!.id, colorId: 'plaid' }),
    ).rejects.toMatchObject({ code: 'invalid_color' });
  });

  it('enforces the pet limit', async () => {
    const player = await createPlayer();
    await prisma.user.update({ where: { id: player.id }, data: { isAdmin: false } });
    const { config, species, colors } = getGameData();
    const req = { name: 'Pal', speciesId: species[0]!.id, colorId: colors[0]!.id };
    for (let i = 0; i < config.maxPetsPerUser; i++) await adoptPet(player.id, req);
    await expect(adoptPet(player.id, req)).rejects.toMatchObject({ code: 'pet_limit' });
  });

  it('lets an admin have more pets', async () => {
    const player = await createPlayer();
    await prisma.user.update({ where: { id: player.id }, data: { isAdmin: true } });
    const { config, species, colors } = getGameData();
    const req = { name: 'Pal', speciesId: species[0]!.id, colorId: colors[0]!.id };
    expect(config.maxPetsPerAdmin).toBeGreaterThan(config.maxPetsPerUser);
    for (let i = 0; i < config.maxPetsPerAdmin; i++) await adoptPet(player.id, req);
    await expect(adoptPet(player.id, req)).rejects.toMatchObject({ code: 'pet_limit' });
  });

  it("hides other players' pets", async () => {
    const { pet } = await playerWithPet();
    const stranger = await createPlayer();
    await expect(getPet(stranger.id, pet.id)).rejects.toMatchObject({ status: 404 });
    await expect(careForPet(stranger.id, pet.id, 'feed', food().id)).rejects.toMatchObject({ status: 404 });
  });
});

describe('stat decay', () => {
  it('is computed from elapsed time when the pet is read', async () => {
    const { player, pet } = await playerWithPet();
    const { decayPerHour } = getGameData().config.stats;
    clock.advance(3 * HOUR_MS);
    const later = await getPet(player.id, pet.id);
    expect(later.stats.hunger).toBeCloseTo(pet.stats.hunger - 3 * decayPerHour.hunger);
    expect(later.stats.happiness).toBeCloseTo(pet.stats.happiness - 3 * decayPerHour.happiness);
  });
});

describe('feeding', () => {
  it('consumes one food and applies its effects', async () => {
    const { player, pet } = await playerWithPet();
    const item = food();
    await giveItem(player.id, item.id, 2);
    const owned = await getOwnedQuantity(prisma, player.id, item.id);
    await setStats(pet.id, { hunger: 30 });

    const fed = await careForPet(player.id, pet.id, 'feed', item.id);

    expect(fed.stats.hunger).toBeCloseTo(30 + (item.effects.hunger ?? 0));
    expect(await getOwnedQuantity(prisma, player.id, item.id)).toBe(owned - 1);
  });

  it('refuses non-food, unowned food, and a pet that is already full', async () => {
    const { player, pet } = await playerWithPet();
    await setStats(pet.id, { hunger: 30 });
    await giveItem(player.id, toy().id);
    await expect(careForPet(player.id, pet.id, 'feed', toy().id)).rejects.toMatchObject({ code: 'wrong_item' });

    const unowned = items().find((i) => i.category === 'food' && i.id !== food().id)!;
    await expect(careForPet(player.id, pet.id, 'feed', unowned.id)).rejects.toMatchObject({ code: 'item_not_owned' });

    await giveItem(player.id, food().id);
    await setStats(pet.id, { hunger: 100 });
    await expect(careForPet(player.id, pet.id, 'feed', food().id)).rejects.toMatchObject({ code: 'too_full' });
  });
});

describe('playing', () => {
  it('uses an owned toy without consuming it, then enforces the cooldown', async () => {
    const { player, pet } = await playerWithPet();
    const item = toy();
    await giveItem(player.id, item.id);
    const owned = await getOwnedQuantity(prisma, player.id, item.id);
    await setStats(pet.id, { happiness: 20 });

    const played = await careForPet(player.id, pet.id, 'play', item.id);
    expect(played.stats.happiness).toBeCloseTo(20 + (item.effects.happiness ?? 0));
    expect(played.playReadyAt).not.toBeNull();
    expect(await getOwnedQuantity(prisma, player.id, item.id)).toBe(owned);

    await expect(careForPet(player.id, pet.id, 'play', item.id)).rejects.toMatchObject({ code: 'cooldown' });

    clock.advance(getGameData().config.actions.playCooldownMinutes * MINUTE_MS + 1000);
    await expect(careForPet(player.id, pet.id, 'play', item.id)).resolves.toBeTruthy();
  });

  it('refuses toys the player does not own', async () => {
    const { pet, player } = await playerWithPet();
    const unowned = items().find((i) => i.category === 'toy' && i.id !== toy().id)!;
    await expect(careForPet(player.id, pet.id, 'play', unowned.id)).rejects.toMatchObject({ code: 'item_not_owned' });
  });
});

describe('resting', () => {
  it('needs an owned bed and has its own cooldown', async () => {
    const { player, pet } = await playerWithPet();
    await giveItem(player.id, notBed().id);
    await expect(careForPet(player.id, pet.id, 'rest', notBed().id)).rejects.toMatchObject({ code: 'wrong_item' });

    await giveItem(player.id, bed().id);
    await setStats(pet.id, { health: 40 });
    const rested = await careForPet(player.id, pet.id, 'rest', bed().id);
    expect(rested.stats.health).toBeCloseTo(40 + (bed().restEffects!.health ?? 0));

    await expect(careForPet(player.id, pet.id, 'rest', bed().id)).rejects.toMatchObject({ code: 'cooldown' });
    clock.advance(getGameData().config.actions.restCooldownMinutes * MINUTE_MS + 1000);
    await expect(careForPet(player.id, pet.id, 'rest', bed().id)).resolves.toBeTruthy();
  });
});
