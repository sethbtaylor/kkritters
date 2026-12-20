// The farm field in Sunny Acres: buy a plot, make rows, plant a row of seeds, and water it.
// A row only grows while it is wet: each watering keeps it wet for wetMinutes (an hour), and
// after growMinutes (3 hours) of wet time the whole row is ready to harvest. A row left dry just
// stops growing; nothing ever dies.
//
// The plot is a walkable level: a garden area with the row slots, and land around it where you
// build pens and barns (homes for Puffhens, which lay eggs) and decorations. More land can be
// bought; it grows right and down. Other players can visit and look around, but only the owner
// changes anything. Where things may go is checked with the shared layout (@kk/shared farm.ts).
//
// Growth is kept as "wet time so far, up to settledAt" plus the wet time since then (until
// wetUntil), so it never needs a timer: it is worked out whenever someone looks.
import { farmPlacementProblem, type FarmFieldDTO, type FarmListingDTO, type FarmRowDTO } from '@kk/shared';
import { prisma, type Db } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { clock, MINUTE_MS } from '../lib/clock.ts';
import { badRequest, conflict, notFound } from '../lib/errors.ts';
import { addItem, removeItem } from './inventory.ts';
import { farmAnimalOf } from './farm.ts';
import { debit } from './wallet.ts';

export const FARM_PLOT_REASON = 'farm:plot';
export const FARM_ROW_REASON = 'farm:row';
export const FARM_LAND_REASON = 'farm:land';
export const FARM_BUILD_REASON = 'farm:build';
export const FARM_ANIMAL_REASON = 'farm:animal';

interface RowRecord {
  slot: number;
  seedId: string | null;
  growthMs: number;
  settledAt: Date | null;
  wetUntil: Date | null;
}

/** Seeds that grow in the field: food items with growMinutes and a produceId (like the garden). */
export function fieldSeeds() {
  return getGameData().items.flatMap((i) => (i.category === 'food' && i.growMinutes && i.produceId && !i.retired ? [{ id: i.id, produceId: i.produceId }] : []));
}

const seedOf = (seedId: string) => fieldSeeds().find((i) => i.id === seedId);

/** Wet time a row has grown by `now`, capped at what it needs. */
export function grownMs(row: RowRecord, now: number) {
  const need = getGameData().farmField.growMinutes * MINUTE_MS;
  if (!row.seedId) return 0;
  const since = row.settledAt && row.wetUntil ? Math.max(0, Math.min(now, row.wetUntil.getTime()) - row.settledAt.getTime()) : 0;
  return Math.min(need, row.growthMs + since);
}

const isReady = (row: RowRecord, now: number) => !!row.seedId && grownMs(row, now) >= getGameData().farmField.growMinutes * MINUTE_MS;

function rowDTO(row: RowRecord, now: number): FarmRowDTO {
  return {
    slot: row.slot,
    seedId: row.seedId,
    grownMs: grownMs(row, now),
    wetUntil: row.seedId && row.wetUntil ? row.wetUntil.toISOString() : null,
    ready: isReady(row, now),
  };
}

/** Farm animals you can buy for a pen or barn: items with a farmAnimal block. */
export function farmAnimalIds() {
  return getGameData().items.flatMap((i) => (i.category === 'furniture' && i.farmAnimal && !i.retired ? [i.id] : []));
}

const kindOf = (kind: string) => getGameData().farmField.buildings.find((b) => b.id === kind);
const landSize = (level: number) => {
  const steps = getGameData().farmField.land;
  return steps[Math.min(level, steps.length - 1)]!;
};

/** A farm, as its owner (viewerId = userId) or a visitor sees it. */
export async function getFarmField(db: Db, userId: string, viewerId = userId): Promise<FarmFieldDTO> {
  const cfg = getGameData().farmField;
  const user = await db.user.findUnique({ where: { id: userId }, select: { farmRows: true, farmLand: true, coins: true, displayName: true } });
  if (!user) throw notFound("That farm isn't there.");
  const mine = userId === viewerId;
  if (!mine && user.farmRows === 0) throw notFound(`${user.displayName} doesn't have a farm yet.`);
  const [rows, buildings] = await Promise.all([
    db.farmFieldRow.findMany({ where: { userId }, orderBy: { slot: 'asc' } }),
    db.farmBuilding.findMany({ where: { userId }, orderBy: { createdAt: 'asc' }, include: { animals: { orderBy: { id: 'asc' } } } }),
  ]);
  const now = clock.now().getTime();
  return {
    ownerId: userId,
    ownerName: user.displayName,
    mine,
    owned: user.farmRows > 0,
    rowSpots: user.farmRows,
    startRows: cfg.startRows,
    maxRows: cfg.maxRows,
    plotPrice: cfg.plotPrice,
    rowPrice: cfg.rowPrice,
    seedsPerRow: cfg.seedsPerRow,
    harvestPerRow: cfg.harvestPerRow,
    growMinutes: cfg.growMinutes,
    wetMinutes: cfg.wetMinutes,
    seedIds: fieldSeeds().map((s) => s.id),
    rows: rows.map((r) => rowDTO(r, now)),
    land: user.farmLand,
    landSteps: cfg.land,
    buildingKinds: cfg.buildings,
    buildings: buildings.map((b) => ({
      id: b.id,
      kind: b.kind,
      x: b.x,
      y: b.y,
      animals: b.animals.map((a) => ({ id: a.id, itemId: a.itemId, eggAt: eggAt(a).toISOString() })),
    })),
    animalIds: farmAnimalIds(),
    serverNow: new Date(now).toISOString(),
    coins: mine ? user.coins : 0,
  };
}

/** When a farm animal's next egg is ready. */
function eggAt(a: { itemId: string; since: Date }) {
  const minutes = farmAnimalOf(a.itemId)?.layMinutes ?? 60;
  return new Date(a.since.getTime() + minutes * MINUTE_MS);
}

/** Farms you can visit: everyone else who has one, friends first. */
export async function listFarms(viewerId: string): Promise<FarmListingDTO[]> {
  const [users, friendships] = await Promise.all([
    prisma.user.findMany({ where: { farmRows: { gt: 0 }, id: { not: viewerId } }, select: { id: true, displayName: true }, orderBy: { displayName: 'asc' } }),
    prisma.friendship.findMany({ where: { acceptedAt: { not: null }, OR: [{ userAId: viewerId }, { userBId: viewerId }] }, select: { userAId: true, userBId: true } }),
  ]);
  const friends = new Set(friendships.map((f) => (f.userAId === viewerId ? f.userBId : f.userAId)));
  const list = users.map((u) => ({ userId: u.id, displayName: u.displayName, friend: friends.has(u.id) }));
  return [...list.filter((f) => f.friend), ...list.filter((f) => !f.friend)];
}

async function ownedPlot(db: Db, userId: string) {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { farmRows: true, farmLand: true } });
  if (user.farmRows === 0) throw badRequest('Buy the farm plot first.', 'no_plot');
  return user;
}

/** Buy the next land size: the fence moves out to the right and down. */
export async function buyFarmLand(userId: string) {
  const cfg = getGameData().farmField;
  return prisma.$transaction(async (tx) => {
    const { farmLand } = await ownedPlot(tx, userId);
    const next = cfg.land[farmLand + 1];
    if (!next) throw badRequest('Your farm is as big as it gets!', 'max_land');
    const { count } = await tx.user.updateMany({ where: { id: userId, farmLand }, data: { farmLand: farmLand + 1 } });
    if (count === 0) throw conflict('Try that again.', 'busy');
    if (next.price > 0) await debit(tx, userId, next.price, FARM_LAND_REASON, String(farmLand + 1));
    return getFarmField(tx, userId);
  });
}

async function checkSpot(db: Db, userId: string, land: number, kind: string, x: number, y: number, movingId?: string) {
  const b = kindOf(kind);
  if (!b) throw badRequest("That isn't something you can build.", 'unknown_building');
  const others = await db.farmBuilding.findMany({ where: { userId, ...(movingId ? { id: { not: movingId } } : {}) }, select: { kind: true, x: true, y: true } });
  const rects = others.flatMap((o) => {
    const k = kindOf(o.kind);
    return k ? [{ x: o.x, y: o.y, w: k.w, h: k.h }] : [];
  });
  const problem = farmPlacementProblem(landSize(land), getGameData().farmField.maxRows, { x, y, w: b.w, h: b.h }, rects);
  if (problem) throw badRequest(problem, 'bad_spot');
  return { kind: b, count: others.filter((o) => o.kind === kind).length };
}

/** Buy and build something on your land. */
export async function buildOnFarm(userId: string, kind: string, x: number, y: number) {
  return prisma.$transaction(async (tx) => {
    const { farmLand } = await ownedPlot(tx, userId);
    const { kind: b, count } = await checkSpot(tx, userId, farmLand, kind, x, y);
    if (count >= b.max) throw badRequest(`You already have ${b.max === 1 ? 'a' : b.max} ${b.name}${b.max === 1 ? '' : 's'}!`, 'max_buildings');
    await tx.farmBuilding.create({ data: { userId, kind, x, y } });
    if (b.price > 0) await debit(tx, userId, b.price, FARM_BUILD_REASON, kind);
    return getFarmField(tx, userId);
  });
}

/** Move something you built (its Puffhens come along). */
export async function moveFarmBuilding(userId: string, buildingId: string, x: number, y: number) {
  return prisma.$transaction(async (tx) => {
    const { farmLand } = await ownedPlot(tx, userId);
    const building = await tx.farmBuilding.findFirst({ where: { id: buildingId, userId } });
    if (!building) throw notFound("That isn't on your farm.");
    await checkSpot(tx, userId, farmLand, building.kind, x, y, building.id);
    await tx.farmBuilding.update({ where: { id: building.id }, data: { x, y } });
    return getFarmField(tx, userId);
  });
}

/** Buy a Puffhen to live in one of your pens or barns. */
export async function addFarmAnimal(userId: string, buildingId: string, itemId: string) {
  const item = getGameData().itemsById.get(itemId);
  if (!item || item.retired || !farmAnimalOf(itemId)) throw badRequest("That isn't a farm animal.", 'not_an_animal');
  return prisma.$transaction(async (tx) => {
    const building = await tx.farmBuilding.findFirst({ where: { id: buildingId, userId }, include: { _count: { select: { animals: true } } } });
    if (!building) throw notFound("That isn't on your farm.");
    const kind = kindOf(building.kind);
    if (!kind?.capacity) throw badRequest('Puffhens need a pen or a barn to live in.', 'not_a_home');
    if (building._count.animals >= kind.capacity) throw badRequest(`This ${kind.name} is full!`, 'home_full');
    await tx.farmAnimal.create({ data: { userId, buildingId, itemId, since: clock.now() } });
    if (item.price > 0) await debit(tx, userId, item.price, FARM_ANIMAL_REASON, itemId);
    return getFarmField(tx, userId);
  });
}

/** Collect a farm animal's egg once it's ready; the next one starts then. */
export async function collectFarmEgg(userId: string, animalId: string) {
  return prisma.$transaction(async (tx) => {
    const animal = await tx.farmAnimal.findFirst({ where: { id: animalId, userId } });
    const info = animal && farmAnimalOf(animal.itemId);
    if (!animal || !info) throw notFound("That Puffhen isn't on your farm.");
    const readyAt = eggAt(animal);
    const now = clock.now();
    if (now < readyAt) throw badRequest('No egg yet. Check back soon!', 'egg_not_ready', { readyAt: readyAt.toISOString() });
    // Conditional update: a double-tap can't collect the same egg twice.
    const { count } = await tx.farmAnimal.updateMany({ where: { id: animal.id, since: animal.since }, data: { since: now } });
    if (count === 0) throw badRequest('No egg yet. Check back soon!', 'egg_not_ready');
    await addItem(tx, userId, info.eggId, 1);
    return { field: await getFarmField(tx, userId), eggId: info.eggId };
  });
}

export async function buyFarmPlot(userId: string) {
  const cfg = getGameData().farmField;
  return prisma.$transaction(async (tx) => {
    // Conditional update: two quick taps can't buy it twice.
    const { count } = await tx.user.updateMany({ where: { id: userId, farmRows: 0 }, data: { farmRows: cfg.startRows } });
    if (count === 0) throw conflict('You already have a farm plot!', 'already_owned');
    if (cfg.plotPrice > 0) await debit(tx, userId, cfg.plotPrice, FARM_PLOT_REASON);
    return getFarmField(tx, userId);
  });
}

export async function buyFarmRow(userId: string) {
  const cfg = getGameData().farmField;
  return prisma.$transaction(async (tx) => {
    const { farmRows } = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { farmRows: true } });
    if (farmRows === 0) throw badRequest('Buy the farm plot first.', 'no_plot');
    if (farmRows >= cfg.maxRows) throw badRequest('Your field is as big as it gets!', 'max_rows');
    const { count } = await tx.user.updateMany({ where: { id: userId, farmRows }, data: { farmRows: farmRows + 1 } });
    if (count === 0) throw conflict('Try that again.', 'busy');
    if (cfg.rowPrice > 0) await debit(tx, userId, cfg.rowPrice, FARM_ROW_REASON, String(farmRows));
    return getFarmField(tx, userId);
  });
}

function checkSlot(slot: number, rowSpots: number) {
  if (rowSpots === 0) throw badRequest('Buy the farm plot first.', 'no_plot');
  if (!Number.isInteger(slot) || slot < 0 || slot >= rowSpots) throw notFound('There is no spot for a row there.');
}

/** Make (till) a row in an empty spot. */
export async function tillRow(userId: string, slot: number) {
  return prisma.$transaction(async (tx) => {
    const { farmRows } = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { farmRows: true } });
    checkSlot(slot, farmRows);
    const existing = await tx.farmFieldRow.findUnique({ where: { userId_slot: { userId, slot } } });
    if (existing) throw conflict('There is already a row here.', 'row_exists');
    await tx.farmFieldRow.create({ data: { userId, slot } });
    return getFarmField(tx, userId);
  });
}

async function findRow(db: Db, userId: string, slot: number) {
  const row = await db.farmFieldRow.findUnique({ where: { userId_slot: { userId, slot } } });
  if (!row) throw notFound('Make a row there first.');
  return row;
}

/** Plant a whole row with one kind of seed. */
export async function plantRow(userId: string, slot: number, seedId: string) {
  const cfg = getGameData().farmField;
  const seed = seedOf(seedId);
  if (!seed) throw badRequest('Choose a seed to plant.', 'not_a_seed');
  return prisma.$transaction(async (tx) => {
    const row = await findRow(tx, userId, slot);
    if (row.seedId) throw conflict('Something is already growing in this row.', 'already_planted');
    const { count } = await tx.farmFieldRow.updateMany({
      where: { id: row.id, seedId: null },
      data: { seedId, growthMs: 0, settledAt: null, wetUntil: null, plantedAt: clock.now() },
    });
    if (count === 0) throw conflict('Something is already growing in this row.', 'already_planted');
    await removeItem(tx, userId, seedId, cfg.seedsPerRow);
    return getFarmField(tx, userId);
  });
}

/** Water a row: it grows for the next wetMinutes. Watering early just starts the hour over. */
export async function waterRow(userId: string, slot: number) {
  const cfg = getGameData().farmField;
  return prisma.$transaction(async (tx) => {
    const row = await findRow(tx, userId, slot);
    if (!row.seedId) throw badRequest('Plant some seeds in this row first.', 'nothing_planted');
    const now = clock.now();
    if (isReady(row, now.getTime())) throw badRequest('This row is ready to harvest!', 'ready');
    const { count } = await tx.farmFieldRow.updateMany({
      where: { id: row.id, seedId: row.seedId, growthMs: row.growthMs, settledAt: row.settledAt },
      data: { growthMs: grownMs(row, now.getTime()), settledAt: now, wetUntil: new Date(now.getTime() + cfg.wetMinutes * MINUTE_MS) },
    });
    if (count === 0) throw conflict('Try that again.', 'busy');
    return getFarmField(tx, userId);
  });
}

/** Harvest a ready row: all its crops go in your bag and the row is empty again. */
export async function harvestRow(userId: string, slot: number) {
  const cfg = getGameData().farmField;
  return prisma.$transaction(async (tx) => {
    const row = await findRow(tx, userId, slot);
    const seed = row.seedId ? seedOf(row.seedId) : undefined;
    if (!row.seedId || !seed) throw badRequest('Nothing is growing in this row.', 'nothing_planted');
    if (!isReady(row, clock.now().getTime())) throw badRequest('This row is still growing.', 'still_growing');
    // Conditional clear: a double-tap can't harvest the same row twice.
    const { count } = await tx.farmFieldRow.updateMany({
      where: { id: row.id, seedId: row.seedId },
      data: { seedId: null, growthMs: 0, settledAt: null, wetUntil: null, plantedAt: null },
    });
    if (count === 0) throw notFound('Nothing is growing in this row.');
    await addItem(tx, userId, seed.produceId, cfg.harvestPerRow);
    return { field: await getFarmField(tx, userId), produceId: seed.produceId, quantity: cfg.harvestPerRow };
  });
}
