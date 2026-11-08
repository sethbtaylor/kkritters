import { describe, expect, it } from 'vitest';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { credit, debit } from '../src/services/wallet.ts';
import { createPlayer, getCoins, ledgerTotal, setCoins } from './helpers.ts';

describe('wallet', () => {
  it('starts new players with the configured coins, recorded in the ledger', async () => {
    const player = await createPlayer();
    expect(await getCoins(player.id)).toBe(getGameData().config.startingCoins);
    expect(await ledgerTotal(player.id)).toBe(getGameData().config.startingCoins);
  });

  it('credits and debits, keeping the ledger in sync with the balance', async () => {
    const player = await createPlayer();
    await prisma.$transaction((tx) => credit(tx, player.id, 120, 'test'));
    await prisma.$transaction((tx) => debit(tx, player.id, 70, 'test'));
    const coins = await getCoins(player.id);
    expect(coins).toBe(getGameData().config.startingCoins + 50);
    expect(await ledgerTotal(player.id)).toBe(coins);
  });

  it('rejects an overdraft without touching the balance or ledger', async () => {
    const player = await createPlayer();
    const before = await getCoins(player.id);
    const ledgerRowsBefore = await prisma.coinLedger.count({ where: { userId: player.id } });

    await expect(prisma.$transaction((tx) => debit(tx, player.id, before + 1, 'test'))).rejects.toMatchObject({
      code: 'insufficient_funds',
    });
    expect(await getCoins(player.id)).toBe(before);
    expect(await prisma.coinLedger.count({ where: { userId: player.id } })).toBe(ledgerRowsBefore);
  });

  it('refuses zero, negative and fractional amounts', async () => {
    const player = await createPlayer();
    for (const bad of [0, -5, 1.5, Number.NaN]) {
      await expect(prisma.$transaction((tx) => credit(tx, player.id, bad, 'test'))).rejects.toThrow();
      await expect(prisma.$transaction((tx) => debit(tx, player.id, bad, 'test'))).rejects.toThrow();
    }
  });

  it('never overdraws when many debits race', async () => {
    const player = await createPlayer();
    await setCoins(player.id, 100);
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => prisma.$transaction((tx) => debit(tx, player.id, 30, 'race'))),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    expect(await getCoins(player.id)).toBe(10);
  });
});
