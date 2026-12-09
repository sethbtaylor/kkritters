import type { Challenge } from '@kk/shared';
import { describe, expect, it } from 'vitest';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { clock, DAY_MS } from '../src/lib/clock.ts';
import { dayKey } from '../src/lib/dayKey.ts';
import { checkChallenges, getChallenges, pickTodaysChallenges } from '../src/services/challenges.ts';
import { finishGame, startGame } from '../src/services/minigames.ts';
import { credit } from '../src/services/wallet.ts';
import { createPlayer, getCoins, ledgerTotal, patchGameData } from './helpers.ts';

const arcade = () => getGameData().minigames.find((g) => g.kind === 'match3')!;
const today = () => dayKey(clock.now(), getGameData().config.dailyResetTimezone);

const mixedPool: Challenge[] = [
  { id: 'rounds_2', metric: 'rounds_played', target: 2, bonusCoins: 15, label: 'Play 2 rounds', description: 'x' },
  { id: 'coins_10', metric: 'coins_earned', target: 10, bonusCoins: 5, label: 'Earn 10 coins', description: 'x' },
  { id: 'job_1', metric: 'job_shifts', target: 1, bonusCoins: 20, label: 'Work a shift', description: 'x' },
  { id: 'rounds_5', metric: 'rounds_played', target: 5, bonusCoins: 30, label: 'Play 5 rounds', description: 'x' },
  { id: 'coins_30', metric: 'coins_earned', target: 30, bonusCoins: 10, label: 'Earn 30 coins', description: 'x' },
];

/** Sets a pool with exactly one challenge, so progress on it can never be muddied by another. */
function onlyChallenge(c: Challenge) {
  patchGameData((data) => {
    data.challenges = [c];
  });
}

describe('daily challenges: picking the day’s subset', () => {
  it('picks the same subset for everyone on a given day, but not the whole pool', () => {
    patchGameData((data) => {
      data.challenges = mixedPool;
    });
    const day = today();
    const a = pickTodaysChallenges(day);
    const b = pickTodaysChallenges(day);
    expect(a.map((c) => c.id)).toEqual(b.map((c) => c.id));
    expect(a.length).toBeLessThan(mixedPool.length);
    expect(a.length).toBeGreaterThan(0);
  });

  it('can pick a different subset on a different day', () => {
    patchGameData((data) => {
      data.challenges = mixedPool;
    });
    const picks = new Set<string>();
    for (let i = 0; i < 30; i++) {
      picks.add(
        pickTodaysChallenges(`2026-01-${String(i + 1).padStart(2, '0')}`)
          .map((c) => c.id)
          .join(','),
      );
    }
    expect(picks.size).toBeGreaterThan(1);
  });
});

describe('daily challenges: progress and payout', () => {
  it('tracks rounds played from real rounds and pays the bonus once the target is reached', async () => {
    onlyChallenge({ id: 'rounds_2', metric: 'rounds_played', target: 2, bonusCoins: 15, label: 'Play 2 rounds', description: 'x' });
    const player = await createPlayer();
    const game = arcade();
    const before = await getCoins(player.id);

    const r1 = await startGame(player.id, game.id);
    clock.advance(60_000);
    await finishGame(player.id, game.id, r1.sessionId, 1);
    let progress = (await getChallenges(prisma, player.id)).challenges[0]!;
    expect(progress).toMatchObject({ id: 'rounds_2', progress: 1, done: false });

    const r2 = await startGame(player.id, game.id);
    clock.advance(60_000);
    await finishGame(player.id, game.id, r2.sessionId, 1);
    progress = (await getChallenges(prisma, player.id)).challenges[0]!;
    expect(progress).toMatchObject({ id: 'rounds_2', progress: 2, done: true });

    const coinsFromRounds = Math.floor(1 * game.coinsPerPoint) * 2;
    expect(await getCoins(player.id)).toBe(before + coinsFromRounds + 15);
    expect(await ledgerTotal(player.id)).toBe(await getCoins(player.id));
  });

  it('tracks rounds of one specific game, separately from rounds played overall', async () => {
    const game = arcade();
    onlyChallenge({ id: 'match3_1', metric: 'game_rounds', gameId: game.id, target: 1, bonusCoins: 12, label: 'x', description: 'x' });
    const player = await createPlayer();
    const before = await getCoins(player.id);

    const round = await startGame(player.id, game.id);
    clock.advance(60_000);
    await finishGame(player.id, game.id, round.sessionId, 1);

    const progress = (await getChallenges(prisma, player.id)).challenges[0]!;
    expect(progress).toMatchObject({ id: 'match3_1', progress: 1, done: true });
    expect(await getCoins(player.id)).toBe(before + Math.floor(1 * game.coinsPerPoint) + 12);
  });

  it('reads job-shift progress from the same counter job shifts already use', async () => {
    onlyChallenge({ id: 'job_1', metric: 'job_shifts', target: 1, bonusCoins: 20, label: 'x', description: 'x' });
    const player = await createPlayer();
    const before = await getCoins(player.id);
    const day = today();
    await prisma.dailyCounter.create({ data: { userId: player.id, dayKey: day, key: 'job:shifts', amount: 1 } });

    const progress = (await getChallenges(prisma, player.id)).challenges[0]!;
    expect(progress).toMatchObject({ id: 'job_1', progress: 1, done: false });

    await prisma.$transaction((tx) => checkChallenges(tx, player.id));
    const after = (await getChallenges(prisma, player.id)).challenges[0]!;
    expect(after.done).toBe(true);
    expect(await getCoins(player.id)).toBe(before + 20);
  });

  it("doesn't pay the same bonus twice in a day even past the target", async () => {
    onlyChallenge({ id: 'coins_10', metric: 'coins_earned', target: 10, bonusCoins: 5, label: 'x', description: 'x' });
    const player = await createPlayer();
    const before = await getCoins(player.id);
    // credit(), not a raw counter write: signup already earns starter coins through the real
    // path, which bumped this same counter — going through credit() again stays consistent with it.
    await prisma.$transaction(async (tx) => {
      await credit(tx, player.id, 999, 'test:earn');
      await checkChallenges(tx, player.id);
      await checkChallenges(tx, player.id);
    });

    expect(await getCoins(player.id)).toBe(before + 999 + 5);
    expect(await ledgerTotal(player.id)).toBe(await getCoins(player.id));
  });

  it('resets progress and claims the next day', async () => {
    onlyChallenge({ id: 'coins_10', metric: 'coins_earned', target: 10, bonusCoins: 5, label: 'x', description: 'x' });
    const player = await createPlayer();
    const day1 = today();
    await prisma.$transaction(async (tx) => {
      await credit(tx, player.id, 10, 'test:earn');
      await checkChallenges(tx, player.id);
    });
    expect((await getChallenges(prisma, player.id)).challenges[0]!.done).toBe(true);

    clock.advance(DAY_MS);
    expect(today()).not.toBe(day1);
    const next = (await getChallenges(prisma, player.id)).challenges[0]!;
    expect(next).toMatchObject({ progress: 0, done: false });
  });
});
