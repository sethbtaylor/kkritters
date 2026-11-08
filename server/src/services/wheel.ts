// The daily spin wheel. The server picks the prize (weighted odds from data/wheel.json) and
// pays it; the browser only animates the wheel to the slice it's told.
import { randomInt } from 'node:crypto';
import type { SpinResponse, WheelDTO, WheelPrize } from '@kk/shared';
import { prisma, type Db } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { clock, HOUR_MS } from '../lib/clock.ts';
import { conflict } from '../lib/errors.ts';
import { addItem } from './inventory.ts';
import { credit } from './wallet.ts';

const cooldownMs = () => getGameData().wheel.cooldownHours * HOUR_MS;

/**
 * Picks a prize by weight. `roll` is a whole number from 0 to (total weight - 1); each prize
 * owns a run of rolls as long as its weight.
 */
export function pickPrize(prizes: WheelPrize[], roll = randomInt(prizes.reduce((sum, p) => sum + p.weight, 0))) {
  for (const prize of prizes) {
    if (roll < prize.weight) return prize;
    roll -= prize.weight;
  }
  throw new Error('wheel roll out of range');
}

async function wheelOf(db: Db, userId: string, now = clock.now()): Promise<WheelDTO> {
  const { prizes, cooldownHours } = getGameData().wheel;
  const total = prizes.reduce((sum, p) => sum + p.weight, 0);
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { lastWheelSpinAt: true } });
  const last = await db.wheelSpin.findFirst({ where: { userId }, orderBy: { spunAt: 'desc' }, select: { prizeId: true } });
  const nextAt = user.lastWheelSpinAt ? new Date(user.lastWheelSpinAt.getTime() + cooldownMs()) : null;
  return {
    prizes: prizes.map((p) => ({ ...p, chance: Math.round((p.weight / total) * 1000) / 10 })),
    cooldownHours,
    nextSpinAt: nextAt && nextAt > now ? nextAt.toISOString() : null,
    asOf: now.toISOString(),
    lastPrizeId: last && prizes.some((p) => p.id === last.prizeId) ? last.prizeId : null,
  };
}

export function getWheel(userId: string) {
  return wheelOf(prisma, userId);
}

export async function spinWheel(userId: string): Promise<SpinResponse> {
  return prisma.$transaction(async (tx) => {
    const now = clock.now();
    // Claim the spin first with a conditional update, so two quick clicks can't both spin.
    const { count } = await tx.user.updateMany({
      where: {
        id: userId,
        OR: [{ lastWheelSpinAt: null }, { lastWheelSpinAt: { lte: new Date(now.getTime() - cooldownMs()) } }],
      },
      data: { lastWheelSpinAt: now },
    });
    if (count === 0) {
      const { nextSpinAt } = await wheelOf(tx, userId, now);
      throw conflict('The wheel needs a rest. Come back later for another spin!', 'wheel_cooldown', { nextSpinAt });
    }

    const prize = pickPrize(getGameData().wheel.prizes);
    const spin = await tx.wheelSpin.create({
      data: {
        userId,
        prizeId: prize.id,
        spunAt: now,
        ...(prize.kind === 'coins' ? { coins: prize.amount } : { itemId: prize.itemId, quantity: prize.quantity }),
      },
    });
    if (prize.kind === 'coins') await credit(tx, userId, prize.amount, 'wheel:spin', spin.id);
    else await addItem(tx, userId, prize.itemId, prize.quantity);

    const { coins } = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { coins: true } });
    return { ...(await wheelOf(tx, userId, now)), prizeId: prize.id, coins };
  });
}
