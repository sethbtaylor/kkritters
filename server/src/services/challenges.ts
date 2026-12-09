// Daily challenges: a few of a bigger pool (challenges.json) are picked each day, the same
// ones for everyone, from a hash of the calendar day — so there's nothing to store about which
// challenges are "today's". Progress rides on the same DailyCounter rows other daily limits use
// (minigames.ts, jobs.ts); the bonus pays itself the moment a target is reached, at most once a
// day per challenge, guarded the same way a duplicate friend request or trade already is here
// (a unique-key insert that fails harmlessly the second time).
import type { Challenge } from '@kk/shared';
import { Prisma, type Db, type Tx } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { clock } from '../lib/clock.ts';
import { dayKey } from '../lib/dayKey.ts';
import { credit } from './wallet.ts';

/** How many of the pool are active on any given day. */
const DAILY_COUNT = 3;

const today = () => dayKey(clock.now(), getGameData().config.dailyResetTimezone);

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The same `count` challenges for every player on a given day, deterministic from the date alone. */
export function pickTodaysChallenges(day: string, count = DAILY_COUNT): Challenge[] {
  const pool = [...getGameData().challenges];
  const rng = mulberry32(hashString(day));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return pool.slice(0, Math.min(count, pool.length));
}

/** The DailyCounter key a challenge's progress is read from. `job_shifts` reuses jobs.ts's own counter. */
function counterKeyFor(c: Challenge): string {
  if (c.metric === 'job_shifts') return 'job:shifts';
  if (c.metric === 'game_rounds') return `challenge:game:${c.gameId}`;
  return `challenge:${c.metric}`;
}

const claimKeyFor = (challengeId: string) => `challenge:claimed:${challengeId}`;

/** Adds to a challenge-tracking counter for today (e.g. rounds played). Safe to call every round. */
export async function bumpChallengeCounter(tx: Tx, userId: string, key: string, amount = 1) {
  const day = today();
  await tx.dailyCounter.upsert({
    where: { userId_dayKey_key: { userId, dayKey: day, key } },
    create: { userId, dayKey: day, key, amount },
    update: { amount: { increment: amount } },
  });
}

/** Pays the bonus for any of today's challenges that just reached its target, once each. */
export async function checkChallenges(tx: Tx, userId: string) {
  const day = today();
  for (const c of pickTodaysChallenges(day)) {
    const counter = await tx.dailyCounter.findUnique({
      where: { userId_dayKey_key: { userId, dayKey: day, key: counterKeyFor(c) } },
    });
    if ((counter?.amount ?? 0) < c.target) continue;
    try {
      await tx.dailyCounter.create({ data: { userId, dayKey: day, key: claimKeyFor(c.id), amount: 1 } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue; // already paid today
      throw err;
    }
    await credit(tx, userId, c.bonusCoins, `challenge:${c.id}`);
  }
}

export interface ChallengeProgress {
  id: string;
  label: string;
  description: string;
  target: number;
  progress: number;
  bonusCoins: number;
  done: boolean;
}

export async function getChallenges(db: Db, userId: string): Promise<{ challenges: ChallengeProgress[] }> {
  const day = today();
  const todays = pickTodaysChallenges(day);
  const keys = todays.flatMap((c) => [counterKeyFor(c), claimKeyFor(c.id)]);
  const counters = await db.dailyCounter.findMany({ where: { userId, dayKey: day, key: { in: keys } } });
  const amounts = new Map(counters.map((c) => [c.key, c.amount]));
  return {
    challenges: todays.map((c) => ({
      id: c.id,
      label: c.label,
      description: c.description,
      target: c.target,
      bonusCoins: c.bonusCoins,
      progress: Math.min(c.target, amounts.get(counterKeyFor(c)) ?? 0),
      done: (amounts.get(claimKeyFor(c.id)) ?? 0) > 0,
    })),
  };
}
