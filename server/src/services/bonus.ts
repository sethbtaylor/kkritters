// The daily login bonus (a streak: more Plinks each day in a row) and the yearly birthday
// bonus. Both are paid by the server the first time the player opens the game that day; the
// browser only shows what came back.
import type { Birthday, BonusClaimResponse } from '@kk/shared';
import { toUserDTO } from '../auth/service.ts';
import { prisma } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { clock } from '../lib/clock.ts';
import { dayKey } from '../lib/dayKey.ts';
import { conflict } from '../lib/errors.ts';
import { credit } from './wallet.ts';

/** The day before a "2026-11-02"-style key (calendar math, so daylight saving can't skip a day). */
export function dayBefore(key: string) {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  const prev = new Date(Date.UTC(y, m - 1, d - 1));
  return prev.toISOString().slice(0, 10);
}

/** What day N of a streak pays (1-based; the list repeats after its last day). */
export function streakAmount(streak: number, amounts = getGameData().config.loginBonus.streak) {
  return amounts[(Math.max(1, streak) - 1) % amounts.length]!;
}

const isLeapYear = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Is `key` this birthday? Feb 29 birthdays are celebrated on Feb 28 in years without one. */
export function isBirthday(key: string, birthday: Birthday) {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  if (birthday.month === 2 && birthday.day === 29 && !isLeapYear(y)) return m === 2 && d === 28;
  return m === birthday.month && d === birthday.day;
}

/**
 * Pays whatever is due today: the daily bonus (once per day) and the birthday bonus (once per
 * year, on the day). Safe to call on every page load and from two tabs at once: each payout is
 * claimed with a conditional update first, so it can only happen once.
 */
export async function claimBonuses(userId: string): Promise<BonusClaimResponse> {
  return prisma.$transaction(async (tx) => {
    const { config } = getGameData();
    const today = dayKey(clock.now(), config.dailyResetTimezone);
    const year = Number(today.slice(0, 4));
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });

    let daily: BonusClaimResponse['daily'] = null;
    let streak = user.loginStreak;
    if (user.loginBonusDay !== today) {
      streak = user.loginBonusDay === dayBefore(today) ? user.loginStreak + 1 : 1;
      const { count } = await tx.user.updateMany({
        where: { id: userId, loginBonusDay: user.loginBonusDay },
        data: { loginBonusDay: today, loginStreak: streak },
      });
      if (count === 1) {
        const amount = streakAmount(streak);
        await credit(tx, userId, amount, 'bonus:daily', today);
        daily = { amount, streak };
      }
    }

    let birthday: BonusClaimResponse['birthday'] = null;
    const bday = user.birthMonth && user.birthDay ? { month: user.birthMonth, day: user.birthDay } : null;
    if (bday && config.loginBonus.birthdayCoins > 0 && isBirthday(today, bday) && user.birthdayPaidYear !== year) {
      const { count } = await tx.user.updateMany({
        where: { id: userId, OR: [{ birthdayPaidYear: null }, { birthdayPaidYear: { not: year } }] },
        data: { birthdayPaidYear: year },
      });
      if (count === 1) {
        await credit(tx, userId, config.loginBonus.birthdayCoins, 'bonus:birthday', String(year));
        birthday = { amount: config.loginBonus.birthdayCoins };
      }
    }

    const fresh = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    return { daily, birthday, tomorrow: streakAmount(streak + 1), coins: fresh.coins, user: toUserDTO(fresh) };
  });
}

/** Sets the player's birthday. It can only be set once (so it can't be moved to collect again). */
export async function setBirthday(userId: string, birthday: Birthday) {
  const { count } = await prisma.user.updateMany({
    where: { id: userId, birthMonth: null },
    data: { birthMonth: birthday.month, birthDay: birthday.day },
  });
  if (count === 0) throw conflict('Your birthday is already saved. Ask a grown-up if it needs fixing.', 'birthday_set');
  return toUserDTO(await prisma.user.findUniqueOrThrow({ where: { id: userId } }));
}
