// The ONLY place coin balances change. Every change writes a ledger row so balances can
// always be audited (sum of ledger deltas === balance).
import type { Tx } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { clock } from '../lib/clock.ts';
import { dayKey } from '../lib/dayKey.ts';
import { badRequest } from '../lib/errors.ts';

function assertAmount(amount: number) {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error(`Coin amounts must be positive integers, got ${amount}`);
  }
}

/** DailyCounter key: every coin earned today, from any source. Kept here (not challenges.ts)
 *  to avoid a circular import, since a challenge's own bonus is paid through this function. */
const CHALLENGE_COINS_KEY = 'challenge:coins_earned';

export async function credit(tx: Tx, userId: string, amount: number, reason: string, refId?: string) {
  assertAmount(amount);
  const { coins } = await tx.user.update({
    where: { id: userId },
    data: { coins: { increment: amount } },
    select: { coins: true },
  });
  await tx.coinLedger.create({ data: { userId, delta: amount, balanceAfter: coins, reason, refId } });
  const day = dayKey(clock.now(), getGameData().config.dailyResetTimezone);
  await tx.dailyCounter.upsert({
    where: { userId_dayKey_key: { userId, dayKey: day, key: CHALLENGE_COINS_KEY } },
    create: { userId, dayKey: day, key: CHALLENGE_COINS_KEY, amount },
    update: { amount: { increment: amount } },
  });
  return coins;
}

export async function debit(tx: Tx, userId: string, amount: number, reason: string, refId?: string) {
  assertAmount(amount);
  // Conditional update: matches nothing if the balance is too low, even under concurrent requests.
  const { count } = await tx.user.updateMany({
    where: { id: userId, coins: { gte: amount } },
    data: { coins: { decrement: amount } },
  });
  if (count === 0) {
    throw badRequest(`You don't have enough ${getGameData().config.currency.plural}.`, 'insufficient_funds');
  }
  const { coins } = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { coins: true } });
  await tx.coinLedger.create({ data: { userId, delta: -amount, balanceAfter: coins, reason, refId } });
  return coins;
}
