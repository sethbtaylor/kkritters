import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { SESSION_COOKIE } from '../src/auth/sessions.ts';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { clock, DAY_MS, MINUTE_MS } from '../src/lib/clock.ts';
import { collectPay, getJobs, quitJob, startJob } from '../src/services/jobs.ts';
import { adoptPet, cuddlePet, makePetSick } from '../src/services/pets.ts';
import { createPlayer, getCoins, ledgerTotal, patchGameData } from './helpers.ts';

/** Midday in the game's timezone, so a shift never crosses the daily reset. */
const NOON = new Date('2026-06-10T17:00:00Z');

async function playerWithPet(stats = 90) {
  clock.setNow(NOON);
  const player = await createPlayer();
  const { species, colors } = getGameData();
  const pet = await adoptPet(player.id, { name: 'Pip', speciesId: species[0]!.id, colorId: colors[0]!.id });
  await prisma.pet.update({ where: { id: pet.id }, data: { hunger: stats, happiness: stats, health: stats, statsUpdatedAt: clock.now() } });
  return { player, pet };
}

const shortJob = () => [...getGameData().jobs.jobs].sort((a, b) => a.minutes - b.minutes)[0]!;

describe('Job Office', () => {
  it('pays the promised Plinks once the shift is over, and the pet comes home tired', async () => {
    const { player, pet } = await playerWithPet();
    const job = shortJob();
    const before = await getCoins(player.id);

    const started = await startJob(player.id, pet.id, job.id);
    expect(started.pet.job).toMatchObject({ jobId: job.id, pay: job.pay });
    expect(started.jobs.shiftsUsed).toBe(1);
    // At work: no cuddles, and no pay yet.
    await expect(cuddlePet(player.id, pet.id)).rejects.toMatchObject({ code: 'at_work' });
    await expect(collectPay(player.id, pet.id)).rejects.toMatchObject({ code: 'shift_not_over' });

    clock.advance(job.minutes * MINUTE_MS);
    const result = await collectPay(player.id, pet.id);

    expect(result.earned).toBe(job.pay);
    expect(result.coins).toBe(before + job.pay);
    expect(await getCoins(player.id)).toBe(before + job.pay);
    expect(await ledgerTotal(player.id)).toBe(before + job.pay);
    expect(result.pet.job).toBeNull();
    // Normal decay plus the job's tiredness.
    const { decayPerHour } = getGameData().config.stats;
    const expected = 90 - (decayPerHour.hunger * job.minutes) / 60 + (job.effects.hunger ?? 0);
    expect(result.pet.stats.hunger).toBeCloseTo(expected, 2);
    // Picked up once only.
    await expect(collectPay(player.id, pet.id)).rejects.toMatchObject({ code: 'not_at_work' });
    expect(await getCoins(player.id)).toBe(before + job.pay);
  });

  it('pays what was promised at the start, even if jobs.json changes during the shift', async () => {
    const { player, pet } = await playerWithPet();
    const job = shortJob();
    await startJob(player.id, pet.id, job.id);
    patchGameData((data) => {
      data.jobs.jobs.find((j) => j.id === job.id)!.pay = 9999;
    });
    clock.advance(job.minutes * MINUTE_MS);
    expect((await collectPay(player.id, pet.id)).earned).toBe(job.pay);
  });

  it('coming home early pays nothing and still uses up the shift', async () => {
    const { player, pet } = await playerWithPet();
    const before = await getCoins(player.id);
    await startJob(player.id, pet.id, shortJob().id);
    const { pet: home } = await quitJob(player.id, pet.id);
    expect(home.job).toBeNull();
    expect(await getCoins(player.id)).toBe(before);
    expect((await getJobs(player.id)).shiftsUsed).toBe(1);
    await expect(quitJob(player.id, pet.id)).rejects.toMatchObject({ code: 'not_at_work' });
  });

  it('limits shifts per day and resets the next day', async () => {
    patchGameData((data) => {
      data.jobs.shiftsPerDay = 2;
    });
    const { player, pet } = await playerWithPet();
    const job = shortJob();
    for (let i = 0; i < 2; i++) {
      await startJob(player.id, pet.id, job.id);
      await quitJob(player.id, pet.id);
    }
    await expect(startJob(player.id, pet.id, job.id)).rejects.toMatchObject({ code: 'no_shifts_left' });
    // A refused start doesn't count.
    expect((await getJobs(player.id)).shiftsUsed).toBe(2);

    clock.advance(DAY_MS);
    await prisma.pet.update({ where: { id: pet.id }, data: { hunger: 90, happiness: 90, statsUpdatedAt: clock.now() } });
    expect((await startJob(player.id, pet.id, job.id)).jobs.shiftsUsed).toBe(1);
  });

  it('refuses busy, sick, tired and other players’ pets, and unknown jobs', async () => {
    const { player, pet } = await playerWithPet();
    const job = shortJob();
    await expect(startJob(player.id, pet.id, 'not_a_job')).rejects.toMatchObject({ code: 'invalid_job' });

    const stranger = await createPlayer();
    await expect(startJob(stranger.id, pet.id, job.id)).rejects.toMatchObject({ status: 404 });

    await startJob(player.id, pet.id, job.id);
    await expect(startJob(player.id, pet.id, job.id)).rejects.toMatchObject({ code: 'at_work' });
    await quitJob(player.id, pet.id);

    await makePetSick(player.id, pet.id);
    await expect(startJob(player.id, pet.id, job.id)).rejects.toMatchObject({ code: 'sick' });

    const tired = await playerWithPet(getGameData().jobs.tooTiredBelow - 1);
    await expect(startJob(tired.player.id, tired.pet.id, job.id)).rejects.toMatchObject({ code: 'too_tired' });
    expect((await getJobs(tired.player.id)).shiftsUsed).toBe(0);
  });

  it('ignores pay or timing sent by the browser', async () => {
    const { player, pet } = await playerWithPet();
    const app = createApp({ authRateLimit: false });
    const cookie = `${SESSION_COOKIE}=${player.token}`;
    const before = await getCoins(player.id);

    const start = await request(app)
      .post(`/api/pets/${pet.id}/job`)
      .set('Cookie', cookie)
      .send({ jobId: shortJob().id, pay: 9999, minutes: 0 });
    expect(start.status).toBe(200);
    expect(start.body.pet.job.pay).toBe(shortJob().pay);

    const early = await request(app).post(`/api/pets/${pet.id}/job/collect`).set('Cookie', cookie).send({});
    expect(early.status).toBe(409);
    expect(await getCoins(player.id)).toBe(before);
  });
});
