import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { SESSION_COOKIE } from '../src/auth/sessions.ts';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { clock, DAY_MS, HOUR_MS } from '../src/lib/clock.ts';
import { adoptPet, getPet, listPets, makePetSick, sicknessChance, treatPet } from '../src/services/pets.ts';
import { createPlayer, getCoins, ledgerTotal, patchGameData, setCoins } from './helpers.ts';

async function playerWithPet(name = 'Pip') {
  const player = await createPlayer();
  const { species, colors } = getGameData();
  const pet = await adoptPet(player.id, { name, speciesId: species[0]!.id, colorId: colors[0]!.id });
  return { player, pet };
}

/** Every healthy pet catches something on its daily roll (or never does). */
function setSickChance(chance: number) {
  patchGameData((data) => {
    data.health.sickness.dailyChance = chance;
    data.health.sickness.lowHealthChance = chance;
  });
}

async function setHealth(petId: string, health: number) {
  await prisma.pet.update({ where: { id: petId }, data: { hunger: 90, happiness: 90, health, statsUpdatedAt: clock.now() } });
}

describe('getting sick', () => {
  it('uses the higher chance when Health is low', () => {
    patchGameData((data) => {
      data.health.sickness = { dailyChance: 0.05, lowHealthChance: 0.3, lowHealthBelow: 40, extraHealthDecayPerHour: 1 };
    });
    expect(sicknessChance(80)).toBe(0.05);
    expect(sicknessChance(40)).toBe(0.05);
    expect(sicknessChance(39)).toBe(0.3);
  });

  it("doesn't happen on the day a pet is adopted", async () => {
    setSickChance(1);
    const { player, pet } = await playerWithPet();
    expect((await getPet(player.id, pet.id)).sick).toBe(false);
  });

  it('can happen on a later day, and shows as the sick mood', async () => {
    const { player, pet } = await playerWithPet();
    setSickChance(1);
    clock.advance(DAY_MS);
    const [sick] = await listPets(player.id);
    expect(sick).toMatchObject({ id: pet.id, sick: true, mood: 'sick' });
  });

  it('rolls only once a day', async () => {
    const { player, pet } = await playerWithPet();
    clock.advance(DAY_MS);
    expect((await getPet(player.id, pet.id)).sick).toBe(false); // today's roll: chance is 0 in tests
    setSickChance(1);
    expect((await getPet(player.id, pet.id)).sick).toBe(false); // same day, no second roll
    clock.advance(DAY_MS);
    expect((await getPet(player.id, pet.id)).sick).toBe(true);
  });

  it('makes Health drop faster until the pet is treated', async () => {
    const { player, pet: sickPet } = await playerWithPet('Achoo');
    const wellPet = await adoptPet(player.id, { name: 'Sunny', speciesId: sickPet.speciesId, colorId: sickPet.colorId });
    await makePetSick(player.id, sickPet.id);
    await setHealth(sickPet.id, 80);
    await setHealth(wellPet.id, 80);
    clock.advance(10 * HOUR_MS);

    const sick = await getPet(player.id, sickPet.id);
    const well = await getPet(player.id, wellPet.id);
    const extra = getGameData().health.sickness.extraHealthDecayPerHour;
    expect(well.stats.health - sick.stats.health).toBeCloseTo(10 * extra);
  });
});

describe('the doctor', () => {
  it('charges the price, makes the pet better, and logs the Plinks', async () => {
    const { player, pet } = await playerWithPet();
    const { price, healEffects } = getGameData().health.doctor;
    await setCoins(player.id, price + 5);
    await makePetSick(player.id, pet.id);
    await setHealth(pet.id, 30);

    const result = await treatPet(player.id, pet.id);
    expect(result.charged).toBe(price);
    expect(result.coins).toBe(5);
    expect(await getCoins(player.id)).toBe(5);
    expect(result.pet.sick).toBe(false);
    expect(result.pet.stats.health).toBeCloseTo(Math.min(100, 30 + (healEffects.health ?? 0)));

    const row = await prisma.coinLedger.findFirst({ where: { userId: player.id, reason: 'doctor:treat' } });
    expect(row).toMatchObject({ delta: -price, balanceAfter: 5, refId: pet.id });
  });

  it('keeps the ledger matching the balance', async () => {
    const { player, pet } = await playerWithPet();
    await makePetSick(player.id, pet.id);
    await treatPet(player.id, pet.id);
    expect(await ledgerTotal(player.id)).toBe(await getCoins(player.id));
  });

  it("treats pets for free when the player can't afford it", async () => {
    const { player, pet } = await playerWithPet();
    const { price } = getGameData().health.doctor;
    await setCoins(player.id, price - 1);
    await makePetSick(player.id, pet.id);

    const result = await treatPet(player.id, pet.id);
    expect(result).toMatchObject({ charged: 0, coins: price - 1 });
    expect(result.pet.sick).toBe(false);
    expect(await getCoins(player.id)).toBe(price - 1);
  });

  it('only treats sick pets', async () => {
    const { player, pet } = await playerWithPet();
    await expect(treatPet(player.id, pet.id)).rejects.toMatchObject({ code: 'not_sick' });
  });

  it("won't treat someone else's pet", async () => {
    const { player, pet } = await playerWithPet();
    const stranger = await createPlayer();
    await makePetSick(player.id, pet.id);
    await expect(treatPet(stranger.id, pet.id)).rejects.toMatchObject({ status: 404 });
  });

  it("can't charge twice for one visit", async () => {
    const { player, pet } = await playerWithPet();
    const { price } = getGameData().health.doctor;
    await setCoins(player.id, price * 3);
    await makePetSick(player.id, pet.id);
    const results = await Promise.allSettled([treatPet(player.id, pet.id), treatPet(player.id, pet.id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await getCoins(player.id)).toBe(price * 2);
  });

  it("keeps a cured pet healthy for the rest of the day", async () => {
    const { player, pet } = await playerWithPet();
    clock.advance(DAY_MS);
    setSickChance(1);
    expect((await getPet(player.id, pet.id)).sick).toBe(true);
    await treatPet(player.id, pet.id);
    expect((await getPet(player.id, pet.id)).sick).toBe(false);
  });

  it('works over HTTP, ignoring any price the browser sends', async () => {
    const { player, pet } = await playerWithPet();
    const { price } = getGameData().health.doctor;
    await setCoins(player.id, price * 2);
    await makePetSick(player.id, pet.id);
    const res = await request(createApp({ authRateLimit: false }))
      .post(`/api/pets/${pet.id}/treat`)
      .set('Cookie', `${SESSION_COOKIE}=${player.token}`)
      .send({ price: 0, charged: 0 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ charged: price, coins: price, pet: { sick: false } });
  });
});
