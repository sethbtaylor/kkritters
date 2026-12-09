// The Job Office. A pet works a timed shift (data/jobs.json) and the player picks it up when
// the time is up, which pays the Plinks promised at the start. The server keeps the clock:
// the browser only shows the countdown.
import type { CollectPayResponse, JobsDTO, PetDTO } from '@kk/shared';
import { prisma, type Db, type Pet, type Tx } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { clock, MINUTE_MS } from '../lib/clock.ts';
import { dayKey } from '../lib/dayKey.ts';
import { badRequest, conflict } from '../lib/errors.ts';
import { checkChallenges } from './challenges.ts';
import { currentStats, findOwnPet, savePetEffects, toPetDTO, withOutfit } from './pets.ts';
import { credit } from './wallet.ts';

/** DailyCounter key: shifts started today, all pets together. */
export const SHIFTS_KEY = 'job:shifts';

const today = (now: Date) => dayKey(now, getGameData().config.dailyResetTimezone);

async function jobsOf(db: Db, userId: string, now: Date): Promise<JobsDTO> {
  const counter = await db.dailyCounter.findUnique({
    where: { userId_dayKey_key: { userId, dayKey: today(now), key: SHIFTS_KEY } },
  });
  return { shiftsUsed: counter?.amount ?? 0, shiftsPerDay: getGameData().jobs.shiftsPerDay };
}

export function getJobs(userId: string) {
  return jobsOf(prisma, userId, clock.now());
}

/** Clears a pet's shift. Conditional, so a double tap can't pick the same pet up twice. */
async function endShift(tx: Tx, pet: Pet) {
  const { count } = await tx.pet.updateMany({
    where: { id: pet.id, jobId: pet.jobId, jobEndsAt: pet.jobEndsAt },
    data: { jobId: null, jobStartedAt: null, jobEndsAt: null, jobPay: null },
  });
  if (count === 0) throw conflict(`${pet.name} already came home.`, 'not_at_work');
}

export async function startJob(userId: string, petId: string, jobId: string): Promise<{ pet: PetDTO; jobs: JobsDTO }> {
  const { jobs, shiftsPerDay, tooTiredBelow } = getGameData().jobs;
  const job = jobs.find((j) => j.id === jobId);
  if (!job) throw badRequest('Pick a job from the board.', 'invalid_job');

  return prisma.$transaction(async (tx) => {
    const pet = await findOwnPet(tx, userId, petId);
    const now = clock.now();
    if (pet.jobId) throw conflict(`${pet.name} is already at work!`, 'at_work');
    if (pet.sickSince) throw conflict(`${pet.name} is sick. Visit the doctor first!`, 'sick');
    const stats = currentStats(pet, now);
    if (stats.hunger < tooTiredBelow || stats.happiness < tooTiredBelow) {
      throw conflict(`${pet.name} is too tired to work. Try a snack and some play first!`, 'too_tired');
    }

    // Count the shift first; throwing rolls it back, so a refused start doesn't use one up.
    const day = today(now);
    const counter = await tx.dailyCounter.upsert({
      where: { userId_dayKey_key: { userId, dayKey: day, key: SHIFTS_KEY } },
      create: { userId, dayKey: day, key: SHIFTS_KEY, amount: 1 },
      update: { amount: { increment: 1 } },
    });
    if (counter.amount > shiftsPerDay) {
      throw conflict("That's all the work for today. Come back tomorrow!", 'no_shifts_left');
    }

    const { count } = await tx.pet.updateMany({
      where: { id: pet.id, jobId: null },
      data: { jobId: job.id, jobStartedAt: now, jobEndsAt: new Date(now.getTime() + job.minutes * MINUTE_MS), jobPay: job.pay },
    });
    if (count === 0) throw conflict(`${pet.name} is already at work!`, 'at_work');
    const updated = await tx.pet.findUniqueOrThrow({ where: { id: pet.id }, include: withOutfit });
    return { pet: toPetDTO(updated, now), jobs: await jobsOf(tx, userId, now) };
  });
}

/** The shift is over: the pet comes home a bit tired, and the player gets paid. */
export async function collectPay(userId: string, petId: string): Promise<CollectPayResponse> {
  return prisma.$transaction(async (tx) => {
    const pet = await findOwnPet(tx, userId, petId);
    const now = clock.now();
    if (!pet.jobId || !pet.jobEndsAt) throw conflict(`${pet.name} isn't at work.`, 'not_at_work');
    if (pet.jobEndsAt > now) {
      throw conflict(`${pet.name} is still working!`, 'shift_not_over', { endsAt: pet.jobEndsAt.toISOString() });
    }
    const job = getGameData().jobs.jobs.find((j) => j.id === pet.jobId);
    const earned = pet.jobPay ?? 0;
    await endShift(tx, pet);
    const updated = await savePetEffects(tx, pet, now, job?.effects ?? {});
    const coins =
      earned > 0
        ? await credit(tx, userId, earned, 'job:shift', pet.id)
        : (await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { coins: true } })).coins;
    await checkChallenges(tx, userId);
    return { pet: updated, earned, coins, jobs: await jobsOf(tx, userId, now) };
  });
}

/** Come home before the shift is over: no pay, and the shift still counts for today. */
export async function quitJob(userId: string, petId: string): Promise<{ pet: PetDTO }> {
  return prisma.$transaction(async (tx) => {
    const pet = await findOwnPet(tx, userId, petId);
    if (!pet.jobId) throw conflict(`${pet.name} isn't at work.`, 'not_at_work');
    await endShift(tx, pet);
    const updated = await tx.pet.findUniqueOrThrow({ where: { id: pet.id }, include: withOutfit });
    return { pet: toPetDTO(updated, clock.now()) };
  });
}
