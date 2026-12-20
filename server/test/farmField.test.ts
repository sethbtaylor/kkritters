import { describe, expect, it } from 'vitest';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { clock, MINUTE_MS } from '../src/lib/clock.ts';
import { getOwnedQuantity } from '../src/services/inventory.ts';
import { farmPlacementProblem, FARM_GATE_CLEAR, gardenRect } from '@kk/shared';
import {
  addFarmAnimal,
  buildOnFarm,
  buyFarmLand,
  buyFarmPlot,
  buyFarmRow,
  collectFarmEgg,
  getFarmField,
  harvestRow,
  listFarms,
  moveFarmBuilding,
  plantRow,
  tillRow,
  waterRow,
} from '../src/services/farmField.ts';
import { createPlayer, getCoins, giveItem, setCoins } from './helpers.ts';

/** Real time ticks on a little while a test runs. */
const near = (ms: number) => expect.closeTo(ms, -4);

const SEED = 'food.carrot_seeds';
const CROP = 'food.carrot_puff';

/** A player with a plot, one row made, and seeds. */
async function farmer(seeds = 8) {
  const p = await createPlayer();
  await setCoins(p.id, 5000);
  await buyFarmPlot(p.id);
  await tillRow(p.id, 0);
  await giveItem(p.id, SEED, seeds);
  return p;
}

const row = async (userId: string, slot = 0) => (await getFarmField(prisma, userId)).rows.find((r) => r.slot === slot)!;

describe('farm field', () => {
  it('sells the plot once, then extra rows up to the most a field can have', async () => {
    const cfg = getGameData().farmField;
    const p = await createPlayer();
    await setCoins(p.id, cfg.plotPrice - 1);
    await expect(buyFarmPlot(p.id)).rejects.toMatchObject({ code: 'insufficient_funds' });
    expect((await getFarmField(prisma, p.id)).owned).toBe(false);
    await expect(buyFarmRow(p.id)).rejects.toMatchObject({ code: 'no_plot' });

    await setCoins(p.id, 5000);
    const field = await buyFarmPlot(p.id);
    expect(field).toMatchObject({ owned: true, rowSpots: cfg.startRows, rows: [], coins: 5000 - cfg.plotPrice });
    await expect(buyFarmPlot(p.id)).rejects.toMatchObject({ code: 'already_owned' });

    for (let n = cfg.startRows; n < cfg.maxRows; n++) await buyFarmRow(p.id);
    await expect(buyFarmRow(p.id)).rejects.toMatchObject({ code: 'max_rows' });
    expect(await getCoins(p.id)).toBe(5000 - cfg.plotPrice - (cfg.maxRows - cfg.startRows) * cfg.rowPrice);
    const spent = await prisma.coinLedger.aggregate({ where: { userId: p.id, reason: { startsWith: 'farm:' } }, _sum: { delta: true } });
    expect(spent._sum.delta).toBe(-(cfg.plotPrice + (cfg.maxRows - cfg.startRows) * cfg.rowPrice));
  });

  it('makes rows only in the spots the plot has', async () => {
    const p = await createPlayer();
    await expect(tillRow(p.id, 0)).rejects.toMatchObject({ code: 'no_plot' });
    await setCoins(p.id, 5000);
    await buyFarmPlot(p.id);
    const spots = getGameData().farmField.startRows;
    await tillRow(p.id, 0);
    await expect(tillRow(p.id, 0)).rejects.toMatchObject({ code: 'row_exists' });
    await expect(tillRow(p.id, spots)).rejects.toMatchObject({ status: 404 });
    await expect(tillRow(p.id, -1)).rejects.toMatchObject({ status: 404 });
    expect((await getFarmField(prisma, p.id)).rows).toEqual([{ slot: 0, seedId: null, grownMs: 0, wetUntil: null, ready: false }]);
  });

  it('plants a whole row with seeds from the bag', async () => {
    const cfg = getGameData().farmField;
    const p = await farmer(cfg.seedsPerRow - 1);
    await expect(plantRow(p.id, 0, 'food.apple')).rejects.toMatchObject({ code: 'not_a_seed' });
    await expect(plantRow(p.id, 1, SEED)).rejects.toMatchObject({ status: 404 }); // no row made there
    await expect(plantRow(p.id, 0, SEED)).rejects.toMatchObject({ status: 400 }); // not enough seeds
    expect((await row(p.id)).seedId).toBeNull();
    await giveItem(p.id, SEED, 1);
    await plantRow(p.id, 0, SEED);
    expect(await getOwnedQuantity(prisma, p.id, SEED)).toBe(0);
    expect(await row(p.id)).toMatchObject({ seedId: SEED, grownMs: 0, wetUntil: null, ready: false });
    await giveItem(p.id, SEED, cfg.seedsPerRow);
    await expect(plantRow(p.id, 0, SEED)).rejects.toMatchObject({ code: 'already_planted' });
  });

  it('only grows while watered, pauses when dry, and never dies', async () => {
    const { growMinutes, wetMinutes } = getGameData().farmField;
    const p = await farmer();
    await expect(waterRow(p.id, 0)).rejects.toMatchObject({ code: 'nothing_planted' });
    await plantRow(p.id, 0, SEED);

    // Never watered: two hours later nothing has grown.
    clock.advance(120 * MINUTE_MS);
    expect((await row(p.id)).grownMs).toBe(0);

    await waterRow(p.id, 0);
    clock.advance(30 * MINUTE_MS);
    expect((await row(p.id)).grownMs).toEqual(near(30 * MINUTE_MS));
    // Dries out after an hour; the next five hours add nothing.
    clock.advance((wetMinutes - 30 + 300) * MINUTE_MS);
    expect(await row(p.id)).toMatchObject({ grownMs: wetMinutes * MINUTE_MS, ready: false, seedId: SEED });

    // Watering early just starts the hour over (no stacking).
    await waterRow(p.id, 0);
    clock.advance(10 * MINUTE_MS);
    await waterRow(p.id, 0);
    const r = await row(p.id);
    expect(r.grownMs).toEqual(near((wetMinutes + 10) * MINUTE_MS));
    expect(new Date(r.wetUntil!).getTime()).toEqual(near(clock.now().getTime() + wetMinutes * MINUTE_MS));

    await expect(harvestRow(p.id, 0)).rejects.toMatchObject({ code: 'still_growing' });
    // Keep watering every hour until it has had its full grow time.
    while (!(await row(p.id)).ready) {
      clock.advance(wetMinutes * MINUTE_MS);
      if (!(await row(p.id)).ready) await waterRow(p.id, 0);
    }
    expect((await row(p.id)).grownMs).toBe(growMinutes * MINUTE_MS);
    await expect(waterRow(p.id, 0)).rejects.toMatchObject({ code: 'ready' });
  });

  it('harvests a ready row into the bag, once, and leaves the row ready to plant again', async () => {
    const { growMinutes, wetMinutes, harvestPerRow } = getGameData().farmField;
    const p = await farmer();
    await plantRow(p.id, 0, SEED);
    for (let t = 0; t < growMinutes; t += wetMinutes) {
      await waterRow(p.id, 0);
      clock.advance(wetMinutes * MINUTE_MS);
    }
    const before = await getOwnedQuantity(prisma, p.id, CROP);
    const result = await harvestRow(p.id, 0);
    expect(result).toMatchObject({ produceId: CROP, quantity: harvestPerRow });
    expect(await getOwnedQuantity(prisma, p.id, CROP)).toBe(before + harvestPerRow);
    expect(await row(p.id)).toMatchObject({ seedId: null, grownMs: 0, ready: false });
    await expect(harvestRow(p.id, 0)).rejects.toMatchObject({ code: 'nothing_planted' });
    // Same row, next crop.
    await plantRow(p.id, 0, SEED);
    expect((await row(p.id)).seedId).toBe(SEED);
  });

  it('only lets things go inside the fence, clear of the garden, the gate and each other', () => {
    const land = { w: 28, h: 18 };
    const garden = gardenRect(10);
    const ok = (x: number, y: number, w = 2, h = 2, others: { x: number; y: number; w: number; h: number }[] = []) =>
      farmPlacementProblem(land, 10, { x, y, w, h }, others);
    expect(ok(20, 2)).toBeNull();
    expect(ok(0, 2)).toMatch(/fence/); // on the fence line
    expect(ok(26, 2)).toMatch(/fence/); // pokes through the right fence
    expect(ok(20, 16)).toMatch(/fence/);
    expect(ok(garden.x + 2, garden.y + 2)).toMatch(/garden/);
    expect(ok(garden.x + garden.w, 3)).toMatch(/garden/); // the path around the garden stays clear
    expect(ok(FARM_GATE_CLEAR.x + 1, FARM_GATE_CLEAR.y + 1)).toMatch(/gate/);
    expect(ok(20, 2, 2, 2, [{ x: 21, y: 3, w: 1, h: 1 }])).toMatch(/already/);
    expect(ok(20, 2, 2, 2, [{ x: 22, y: 2, w: 1, h: 1 }])).toBeNull(); // right next to it is fine
    expect(ok(20.5, 2)).toMatch(/not on the farm/);
  });

  it('builds, moves, and sells more land that the fence moves out to', async () => {
    const cfg = getGameData().farmField;
    const pen = cfg.buildings.find((b) => b.id === 'pen')!;
    const p = await createPlayer();
    await setCoins(p.id, 20000);
    await expect(buildOnFarm(p.id, 'pen', 20, 2)).rejects.toMatchObject({ code: 'no_plot' });
    await buyFarmPlot(p.id);
    await expect(buildOnFarm(p.id, 'castle', 20, 2)).rejects.toMatchObject({ code: 'unknown_building' });
    await expect(buildOnFarm(p.id, 'pen', 2, 2)).rejects.toMatchObject({ code: 'bad_spot' });
    let field = await buildOnFarm(p.id, 'pen', 20, 2);
    expect(field.buildings).toEqual([{ id: expect.any(String), kind: 'pen', x: 20, y: 2, animals: [] }]);
    await expect(buildOnFarm(p.id, 'pen', 21, 3)).rejects.toMatchObject({ code: 'bad_spot' });

    // Too far right for the first land; fine once the fence moves out.
    const far = cfg.land[0]!.w;
    await expect(buildOnFarm(p.id, 'scarecrow', far, 3)).rejects.toMatchObject({ code: 'bad_spot' });
    field = await buyFarmLand(p.id);
    expect(field.land).toBe(1);
    await buildOnFarm(p.id, 'scarecrow', far, 3);
    for (let n = 2; n < cfg.land.length; n++) await buyFarmLand(p.id);
    await expect(buyFarmLand(p.id)).rejects.toMatchObject({ code: 'max_land' });

    // Moving: not onto the garden, fine to an open spot, and only your own.
    const penId = field.buildings[0]!.id;
    await expect(moveFarmBuilding(p.id, penId, 3, 3)).rejects.toMatchObject({ code: 'bad_spot' });
    field = await moveFarmBuilding(p.id, penId, 20, 12);
    expect(field.buildings.find((b) => b.id === penId)).toMatchObject({ x: 20, y: 12 });
    const other = await createPlayer();
    await setCoins(other.id, 5000);
    await buyFarmPlot(other.id);
    await expect(moveFarmBuilding(other.id, penId, 20, 2)).rejects.toMatchObject({ status: 404 });

    // Every coin went through the ledger.
    const landCost = cfg.land.slice(1).reduce((sum, l) => sum + l.price, 0);
    const scarecrow = cfg.buildings.find((b) => b.id === 'scarecrow')!.price;
    expect(await getCoins(p.id)).toBe(20000 - cfg.plotPrice - pen.price - scarecrow - landCost);
  });

  it('keeps no more of a building than its limit', async () => {
    const cfg = getGameData().farmField;
    const windmill = cfg.buildings.find((b) => b.id === 'windmill')!;
    const p = await createPlayer();
    await setCoins(p.id, 20000);
    await buyFarmPlot(p.id);
    expect(windmill.max).toBe(1);
    await buildOnFarm(p.id, 'windmill', 20, 2);
    await expect(buildOnFarm(p.id, 'windmill', 20, 8)).rejects.toMatchObject({ code: 'max_buildings' });
  });

  it('keeps Puffhens in a pen up to its size, and they lay eggs on a timer', async () => {
    const cfg = getGameData().farmField;
    const pen = cfg.buildings.find((b) => b.id === 'pen')!;
    const hen = getGameData().itemsById.get('furniture.puffhen')!;
    const lay = hen.category === 'furniture' ? hen.farmAnimal!.layMinutes : 0;
    const p = await createPlayer();
    await setCoins(p.id, 20000);
    await buyFarmPlot(p.id);
    let field = await buildOnFarm(p.id, 'pen', 20, 2);
    field = await buildOnFarm(p.id, 'scarecrow', 20, 10);
    const penId = field.buildings.find((b) => b.kind === 'pen')!.id;
    const crowId = field.buildings.find((b) => b.kind === 'scarecrow')!.id;
    await expect(addFarmAnimal(p.id, crowId, hen.id)).rejects.toMatchObject({ code: 'not_a_home' });
    await expect(addFarmAnimal(p.id, penId, 'food.carrot_seeds')).rejects.toMatchObject({ code: 'not_an_animal' });
    for (let n = 0; n < pen.capacity; n++) field = await addFarmAnimal(p.id, penId, hen.id);
    await expect(addFarmAnimal(p.id, penId, hen.id)).rejects.toMatchObject({ code: 'home_full' });
    const henId = field.buildings.find((b) => b.id === penId)!.animals[0]!.id;

    await expect(collectFarmEgg(p.id, henId)).rejects.toMatchObject({ code: 'egg_not_ready' });
    clock.advance(lay * MINUTE_MS);
    const got = await collectFarmEgg(p.id, henId);
    expect(got.eggId).toBe('food.puffhen_egg');
    expect(await getOwnedQuantity(prisma, p.id, 'food.puffhen_egg')).toBe(1);
    await expect(collectFarmEgg(p.id, henId)).rejects.toMatchObject({ code: 'egg_not_ready' });
    const other = await createPlayer();
    await expect(collectFarmEgg(other.id, henId)).rejects.toMatchObject({ status: 404 });
    expect(await getCoins(p.id)).toBe(20000 - cfg.plotPrice - pen.price - cfg.buildings.find((b) => b.id === 'scarecrow')!.price - pen.capacity * hen.price);
  });

  it('lets visitors look but shows them no coins, and lists farms with friends first', async () => {
    const owner = await createPlayer();
    const visitor = await createPlayer();
    await expect(getFarmField(prisma, owner.id, visitor.id)).rejects.toMatchObject({ status: 404 });
    await setCoins(owner.id, 5000);
    await buyFarmPlot(owner.id);
    const seen = await getFarmField(prisma, owner.id, visitor.id);
    expect(seen).toMatchObject({ owned: true, mine: false, coins: 0, ownerId: owner.id });
    expect((await getFarmField(prisma, owner.id)).mine).toBe(true);
    const list = await listFarms(visitor.id);
    expect(list.find((f) => f.userId === owner.id)).toMatchObject({ friend: false });
    expect(list.some((f) => f.userId === visitor.id)).toBe(false);
  });
});
