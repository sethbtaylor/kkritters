// The town's season: the real calendar (in the game's time zone), unless a grown-up has set one
// with `npm run season -- <season>`. The choice is kept in the GameSetting table, so every
// server process and the admin command agree on it.
import { isSeason, seasonForDate, type Season, type SeasonDTO } from '@kk/shared';
import { prisma } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { clock } from '../lib/clock.ts';

const KEY = 'season';

export async function getSeason(): Promise<SeasonDTO> {
  const row = await prisma.gameSetting.findUnique({ where: { key: KEY } });
  if (row && isSeason(row.value)) return { season: row.value, auto: false };
  return { season: seasonForDate(clock.now(), getGameData().config.dailyResetTimezone), auto: true };
}

/** Sets the season by hand, or 'auto' to go back to following the calendar. */
export async function setSeason(value: Season | 'auto'): Promise<SeasonDTO> {
  if (value === 'auto') await prisma.gameSetting.deleteMany({ where: { key: KEY } });
  else await prisma.gameSetting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
  return getSeason();
}
