import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { WheelPrize } from '@kk/shared';
import { createApp } from '../src/app.ts';
import { SESSION_COOKIE } from '../src/auth/sessions.ts';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { clock, HOUR_MS, MINUTE_MS } from '../src/lib/clock.ts';
import { getOwnedQuantity } from '../src/services/inventory.ts';
import { getWheel, pickPrize, spinWheel } from '../src/services/wheel.ts';
import { createPlayer, firstItem, getCoins, ledgerTotal, patchGameData } from './helpers.ts';

const coinsPrize = (id: string, amount: number, weight = 1): WheelPrize => ({ id, kind: 'coins', amount, weight });

/** A wheel that can only land on one prize, so the test knows what it pays. */
function onlyPrize(prize: WheelPrize) {
  patchGameData((data) => {
    data.wheel.prizes = [prize];
  });
}

describe('daily wheel', () => {
  it('maps rolls to prizes by weight', () => {
    const prizes = [coinsPrize('a', 1, 3), coinsPrize('b', 2, 1), coinsPrize('c', 3, 6)];
    expect([0, 1, 2].map((roll) => pickPrize(prizes, roll).id)).toEqual(['a', 'a', 'a']);
    expect(pickPrize(prizes, 3).id).toBe('b');
    expect([4, 9].map((roll) => pickPrize(prizes, roll).id)).toEqual(['c', 'c']);
    expect(() => pickPrize(prizes, 10)).toThrow();
  });

  it('lands on each prize about as often as its weight says', () => {
    const { prizes } = getGameData().wheel;
    const total = prizes.reduce((sum, p) => sum + p.weight, 0);
    const hits = new Map<string, number>();
    const spins = 20_000;
    for (let i = 0; i < spins; i++) {
      const { id } = pickPrize(prizes);
      hits.set(id, (hits.get(id) ?? 0) + 1);
    }
    for (const prize of prizes) {
      expect((hits.get(prize.id) ?? 0) / spins).toBeCloseTo(prize.weight / total, 1);
    }
  });

  it('pays Plinks prizes through the ledger and records the spin', async () => {
    const player = await createPlayer();
    onlyPrize(coinsPrize('jackpot', 75));
    const before = await getCoins(player.id);

    const result = await spinWheel(player.id);

    expect(result.prizeId).toBe('jackpot');
    expect(result.coins).toBe(before + 75);
    expect(await getCoins(player.id)).toBe(before + 75);
    expect(await ledgerTotal(player.id)).toBe(before + 75);
    const spin = await prisma.wheelSpin.findFirstOrThrow({ where: { userId: player.id } });
    expect(spin).toMatchObject({ prizeId: 'jackpot', coins: 75, itemId: null });
  });

  it('puts item prizes in the bag without touching Plinks', async () => {
    const player = await createPlayer();
    const toy = firstItem('toy');
    onlyPrize({ id: 'toys', kind: 'item', itemId: toy.id, quantity: 2, weight: 1 });
    const before = await getCoins(player.id);
    const owned = await getOwnedQuantity(prisma, player.id, toy.id);

    const result = await spinWheel(player.id);

    expect(result).toMatchObject({ prizeId: 'toys', coins: before, lastPrizeId: 'toys' });
    expect(await getOwnedQuantity(prisma, player.id, toy.id)).toBe(owned + 2);
    expect(await ledgerTotal(player.id)).toBe(before);
  });

  it('allows one spin per cooldown, counted from the last spin', async () => {
    const player = await createPlayer();
    const { cooldownHours } = getGameData().wheel;
    expect((await getWheel(player.id)).nextSpinAt).toBeNull();

    const first = await spinWheel(player.id);
    expect(new Date(first.nextSpinAt!).getTime() - new Date(first.asOf).getTime()).toBe(cooldownHours * HOUR_MS);
    const afterFirst = await getCoins(player.id);

    await expect(spinWheel(player.id)).rejects.toMatchObject({ code: 'wheel_cooldown' });
    clock.advance(cooldownHours * HOUR_MS - MINUTE_MS);
    await expect(spinWheel(player.id)).rejects.toMatchObject({ code: 'wheel_cooldown' });
    expect(await getCoins(player.id)).toBe(afterFirst);
    expect(await prisma.wheelSpin.count({ where: { userId: player.id } })).toBe(1);

    clock.advance(MINUTE_MS);
    expect((await getWheel(player.id)).nextSpinAt).toBeNull();
    await spinWheel(player.id);
    expect(await prisma.wheelSpin.count({ where: { userId: player.id } })).toBe(2);
  });

  it('lets only one of two simultaneous spins through', async () => {
    const player = await createPlayer();
    onlyPrize(coinsPrize('ten', 10));
    const before = await getCoins(player.id);

    const results = await Promise.allSettled([spinWheel(player.id), spinWheel(player.id)]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await getCoins(player.id)).toBe(before + 10);
    expect(await prisma.wheelSpin.count({ where: { userId: player.id } })).toBe(1);
  });

  it('keeps cooldowns separate for each player', async () => {
    const a = await createPlayer();
    const b = await createPlayer();
    await spinWheel(a.id);
    await expect(spinWheel(b.id)).resolves.toMatchObject({ prizeId: expect.any(String) });
  });

  it('shows the odds in percent', async () => {
    const player = await createPlayer();
    patchGameData((data) => {
      data.wheel.prizes = [coinsPrize('a', 5, 1), coinsPrize('b', 10, 2)];
    });
    const { prizes } = await getWheel(player.id);
    expect(prizes.map((p) => p.chance)).toEqual([33.3, 66.7]);
  });

  it('ignores any prize or amount the browser sends', async () => {
    const player = await createPlayer();
    onlyPrize(coinsPrize('small', 5));
    const before = await getCoins(player.id);

    const res = await request(createApp({ authRateLimit: false }))
      .post('/api/wheel/spin')
      .set('Cookie', `${SESSION_COOKIE}=${player.token}`)
      .send({ prizeId: 'plinks-100', amount: 9999, coins: 9999 });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ prizeId: 'small', coins: before + 5 });

    const again = await request(createApp({ authRateLimit: false }))
      .post('/api/wheel/spin')
      .set('Cookie', `${SESSION_COOKIE}=${player.token}`)
      .send({});
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('wheel_cooldown');
  });
});
