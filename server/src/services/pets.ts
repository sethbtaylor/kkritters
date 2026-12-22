import {
  applyEffects,
  computeStats,
  getMood,
  type AdoptRequest,
  type ClothingSlot,
  type PetDTO,
  type PetJobDTO,
  type PetStats,
  type StatEffects,
  type TreatResponse,
} from '@kk/shared';
import { prisma, type Db, type Pet, type PetActivity, type PetEquipment, type Prisma, type Tx } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { clock, MINUTE_MS } from '../lib/clock.ts';
import { dayKey } from '../lib/dayKey.ts';
import { badRequest, conflict, notFound } from '../lib/errors.ts';
import { removeItem, requireOwned } from './inventory.ts';
import { debit } from './wallet.ts';

export type CareAction = 'feed' | 'play' | 'rest';
export type PetWithExtras = Pet & { equipment: PetEquipment[]; activities: PetActivity[] };

/** Prisma `include` that loads what toPetDTO needs. */
export const withOutfit = { equipment: true, activities: true } as const;

export const CUDDLE_KEY = 'cuddle';

/**
 * Stats right now. A sick pet loses extra Health. Stats are always saved at the moment a pet
 * gets sick, so the whole time since `statsUpdatedAt` counts as sick time.
 */
export function currentStats(pet: Pet, now: Date): PetStats {
  const { config, health } = getGameData();
  const stored = { hunger: pet.hunger, happiness: pet.happiness, health: pet.health };
  const extra = pet.sickSince ? health.sickness.extraHealthDecayPerHour : 0;
  return computeStats(stored, now.getTime() - pet.statsUpdatedAt.getTime(), config.stats, extra);
}

const today = (now: Date) => dayKey(now, getGameData().config.dailyResetTimezone);

/** The chance a healthy pet gets sick today: higher when its Health is already low. */
export function sicknessChance(health: number) {
  const { dailyChance, lowHealthChance, lowHealthBelow } = getGameData().health.sickness;
  return health < lowHealthBelow ? lowHealthChance : dailyChance;
}

/**
 * Once a day, a healthy pet might catch a cold. Rolled the first time the pet is loaded that day
 * (a player who was away for a week gets one roll, not seven). The conditional update means two
 * page loads at once can't both roll.
 */
async function rollSickness(db: Db, pet: PetWithExtras, now: Date): Promise<PetWithExtras> {
  const day = today(now);
  if (pet.sickSince || pet.sickCheckedDay === day) return pet;
  const stats = currentStats(pet, now);
  const getsSick = Math.random() < sicknessChance(stats.health);
  const data = getsSick
    ? { ...stats, statsUpdatedAt: now, sickSince: now, sickCheckedDay: day }
    : { sickCheckedDay: day };
  const { count } = await db.pet.updateMany({
    where: { id: pet.id, sickCheckedDay: pet.sickCheckedDay, statsUpdatedAt: pet.statsUpdatedAt },
    data,
  });
  if (count === 0) return db.pet.findUniqueOrThrow({ where: { id: pet.id }, include: withOutfit });
  return { ...pet, ...data };
}

function readyAt(last: Date | null, cooldownMinutes: number, now: Date): Date | null {
  if (!last) return null;
  const ready = new Date(last.getTime() + cooldownMinutes * MINUTE_MS);
  return ready > now ? ready : null;
}

/** Cooldown for a house activity key: "cuddle" or a furniture item with a boost activity. */
function activityCooldownMinutes(key: string): number {
  const { config, itemsById } = getGameData();
  if (key === CUDDLE_KEY) return config.actions.cuddle.cooldownMinutes;
  const item = itemsById.get(key);
  return item?.category === 'furniture' && item.activity?.kind === 'boost' ? item.activity.cooldownMinutes : 0;
}

/** The shift a pet is working at the Job Office, if any. */
export function petJobOf(pet: Pet): PetJobDTO | null {
  if (!pet.jobId || !pet.jobStartedAt || !pet.jobEndsAt) return null;
  return { jobId: pet.jobId, startedAt: pet.jobStartedAt.toISOString(), endsAt: pet.jobEndsAt.toISOString(), pay: pet.jobPay ?? 0 };
}

/** Pets at work can't be fed, played with or cuddled until they're back home. */
function assertHome(pet: Pet) {
  if (pet.jobId) throw conflict(`${pet.name} is at work! Pick them up at the Job Office.`, 'at_work');
}

export function toPetDTO(pet: PetWithExtras, now = clock.now()): PetDTO {
  const { stats: rules, actions } = getGameData().config;
  const stats = currentStats(pet, now);
  const outfit: PetDTO['outfit'] = {};
  for (const worn of pet.equipment) outfit[worn.slot as ClothingSlot] = worn.itemId;
  const activityReadyAt: PetDTO['activityReadyAt'] = {};
  for (const a of pet.activities) {
    const ready = readyAt(a.lastAt, activityCooldownMinutes(a.key), now);
    if (ready) activityReadyAt[a.key] = ready.toISOString();
  }
  return {
    id: pet.id,
    name: pet.name,
    speciesId: pet.speciesId,
    colorId: pet.colorId,
    stats,
    mood: pet.sickSince ? 'sick' : getMood(stats, rules.moodThresholds),
    sick: !!pet.sickSince,
    asOf: now.toISOString(),
    playReadyAt: readyAt(pet.lastPlayedAt, actions.playCooldownMinutes, now)?.toISOString() ?? null,
    restReadyAt: readyAt(pet.lastRestedAt, actions.restCooldownMinutes, now)?.toISOString() ?? null,
    outfit,
    activityReadyAt,
    job: petJobOf(pet),
    createdAt: pet.createdAt.toISOString(),
  };
}

export async function listPets(userId: string) {
  const pets = await prisma.pet.findMany({
    where: { ownerId: userId },
    include: withOutfit,
    orderBy: { createdAt: 'asc' },
  });
  const now = clock.now();
  const checked: PetWithExtras[] = [];
  for (const pet of pets) checked.push(await rollSickness(prisma, pet, now));
  return checked.map((pet) => toPetDTO(pet, now));
}

export async function getPet(userId: string, petId: string) {
  const pet = await prisma.pet.findFirst({ where: { id: petId, ownerId: userId }, include: withOutfit });
  if (!pet) throw notFound("We couldn't find that pet.");
  const now = clock.now();
  return toPetDTO(await rollSickness(prisma, pet, now), now);
}

export async function adoptPet(userId: string, req: AdoptRequest) {
  const { config, speciesById, colorsById } = getGameData();
  const species = speciesById.get(req.speciesId);
  if (!species || species.farmAnimal) throw badRequest('Pick an animal to adopt.', 'invalid_species');
  if (!colorsById.has(req.colorId) || (species.colorIds && !species.colorIds.includes(req.colorId))) {
    throw badRequest(`${species.name}s don't come in that color.`, 'invalid_color');
  }

  return prisma.$transaction(async (tx) => {
    const owned = await tx.pet.count({ where: { ownerId: userId } });
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { isAdmin: true } });
    const limit = user.isAdmin ? Math.max(config.maxPetsPerAdmin, config.maxPetsPerUser) : config.maxPetsPerUser;
    if (owned >= limit) {
      throw badRequest(`You can have up to ${limit} pets.`, 'pet_limit');
    }
    const now = clock.now();
    const start = config.stats.startValue;
    const pet = await tx.pet.create({
      data: {
        ownerId: userId,
        name: req.name,
        speciesId: species.id,
        colorId: req.colorId,
        hunger: start,
        happiness: start,
        health: start,
        statsUpdatedAt: now,
        // No getting sick on the day you're adopted.
        sickCheckedDay: today(now),
      },
      include: withOutfit,
    });
    return toPetDTO(pet, now);
  });
}

function assertCooldown(last: Date | null, minutes: number, now: Date, message: string) {
  const ready = readyAt(last, minutes, now);
  if (ready) throw conflict(message, 'cooldown', { readyAt: ready.toISOString() });
}

export async function findOwnPet(tx: Tx, userId: string, petId: string) {
  const pet = await tx.pet.findFirst({ where: { id: petId, ownerId: userId } });
  if (!pet) throw notFound("We couldn't find that pet.");
  return pet;
}

/**
 * Brings a pet's stats up to date, applies `effects`, and saves with a fresh timestamp.
 * Optimistic check: if the pet changed since it was read, nothing is overwritten.
 */
export async function savePetEffects(
  tx: Tx,
  pet: Pet,
  now: Date,
  effects: StatEffects,
  extra: Prisma.PetUpdateManyMutationInput = {},
) {
  const next = applyEffects(currentStats(pet, now), effects, getGameData().config.stats.max);
  const { count } = await tx.pet.updateMany({
    where: { id: pet.id, statsUpdatedAt: pet.statsUpdatedAt },
    data: { ...next, ...extra, statsUpdatedAt: now },
  });
  if (count === 0) throw conflict(`${pet.name} is busy. Try again!`, 'stale');
  const updated = await tx.pet.findUniqueOrThrow({ where: { id: pet.id }, include: withOutfit });
  return toPetDTO(updated, now);
}

/**
 * Feed (consumes a food), play (uses a toy) or rest (uses a bed). The client only says which
 * item; effects come from items.json.
 */
export async function careForPet(userId: string, petId: string, action: CareAction, itemId: string) {
  const { config, itemsById } = getGameData();
  const item = itemsById.get(itemId);

  return prisma.$transaction(async (tx) => {
    const pet = await findOwnPet(tx, userId, petId);
    assertHome(pet);
    const now = clock.now();
    const extra: Prisma.PetUpdateManyMutationInput = {};
    let effects: StatEffects;

    switch (action) {
      case 'feed': {
        if (item?.category !== 'food' || item.growMinutes) throw badRequest("That's not something pets can eat!", 'wrong_item');
        if (currentStats(pet, now).hunger >= config.stats.tooFullToEatAt) {
          throw conflict(`${pet.name} is too full to eat right now.`, 'too_full');
        }
        await removeItem(tx, userId, item.id, 1);
        effects = item.effects;
        break;
      }
      case 'play': {
        if (item?.category !== 'toy') throw badRequest("That's not a toy!", 'wrong_item');
        assertCooldown(pet.lastPlayedAt, config.actions.playCooldownMinutes, now, `${pet.name} needs a breather before playing again.`);
        await requireOwned(tx, userId, item.id);
        effects = item.effects;
        extra.lastPlayedAt = now;
        break;
      }
      case 'rest': {
        if (item?.category !== 'furniture' || !item.restEffects) {
          throw badRequest("Pets can't rest on that.", 'wrong_item');
        }
        assertCooldown(pet.lastRestedAt, config.actions.restCooldownMinutes, now, `${pet.name} isn't sleepy yet.`);
        await requireOwned(tx, userId, item.id);
        effects = item.restEffects;
        extra.lastRestedAt = now;
        break;
      }
    }

    return savePetEffects(tx, pet, now, effects, extra);
  });
}

/** Records a house activity, failing if this pet did it too recently. */
async function claimActivity(tx: Tx, pet: Pet, key: string, now: Date, message: string) {
  const last = await tx.petActivity.findUnique({ where: { petId_key: { petId: pet.id, key } } });
  assertCooldown(last?.lastAt ?? null, activityCooldownMinutes(key), now, message);
  await tx.petActivity.upsert({
    where: { petId_key: { petId: pet.id, key } },
    create: { petId: pet.id, key, lastAt: now },
    update: { lastAt: now },
  });
}

/**
 * A pet uses a piece of furniture in the house (watch the fish, sit on the sofa...). The
 * furniture has to actually be placed in one of the player's rooms.
 */
export async function useFurniture(userId: string, petId: string, itemId: string) {
  const item = getGameData().itemsById.get(itemId);
  if (item?.category !== 'furniture' || item.activity?.kind !== 'boost') {
    throw badRequest("Pets can't do anything with that.", 'wrong_item');
  }
  const activity = item.activity;

  return prisma.$transaction(async (tx) => {
    const pet = await findOwnPet(tx, userId, petId);
    assertHome(pet);
    const placed = await tx.roomPlacement.count({ where: { itemId, room: { userId } } });
    if (placed === 0) throw badRequest(`Put the ${item.name} in your house first!`, 'not_placed');
    const now = clock.now();
    await claimActivity(tx, pet, item.id, now, `${pet.name} did that a little while ago. Try something else!`);
    return savePetEffects(tx, pet, now, activity.effects);
  });
}

export async function cuddlePet(userId: string, petId: string) {
  const { cuddle } = getGameData().config.actions;
  return prisma.$transaction(async (tx) => {
    const pet = await findOwnPet(tx, userId, petId);
    assertHome(pet);
    const now = clock.now();
    await claimActivity(tx, pet, CUDDLE_KEY, now, `${pet.name} just had a cuddle!`);
    return savePetEffects(tx, pet, now, cuddle.effects);
  });
}

/**
 * The doctor makes a sick pet better. A visit costs a few Plinks, but nobody is turned away:
 * players who can't afford it are treated for free.
 */
export async function treatPet(userId: string, petId: string): Promise<TreatResponse> {
  const { doctor } = getGameData().health;
  return prisma.$transaction(async (tx) => {
    const pet = await findOwnPet(tx, userId, petId);
    if (!pet.sickSince) throw conflict(`${pet.name} is healthy! No need for the doctor today.`, 'not_sick');
    const now = clock.now();
    const { coins: balance } = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { coins: true } });
    const charged = doctor.price > 0 && balance >= doctor.price ? doctor.price : 0;
    const coins = charged ? await debit(tx, userId, charged, 'doctor:treat', pet.id) : balance;
    // Cured pets can't catch something new until tomorrow.
    const updated = await savePetEffects(tx, pet, now, doctor.healEffects, { sickSince: null, sickCheckedDay: today(now) });
    return { pet: updated, charged, coins };
  });
}

/** Dev tools only: makes a pet sick right now, to try the doctor. */
export async function makePetSick(userId: string, petId: string) {
  return prisma.$transaction(async (tx) => {
    const pet = await findOwnPet(tx, userId, petId);
    const now = clock.now();
    // Saving settles the stats at this moment, so sick time starts counting from now.
    return savePetEffects(tx, pet, now, {}, { sickSince: now, sickCheckedDay: today(now) });
  });
}
