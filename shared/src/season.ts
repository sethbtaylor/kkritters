// Seasons: the town follows the real calendar unless a grown-up sets one with `npm run season`.

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

export const SEASON_NAMES: Record<Season, string> = { spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter' };

export const isSeason = (value: unknown): value is Season => SEASONS.includes(value as Season);

/**
 * The season on a date, by month in the given time zone (northern hemisphere): Dec-Feb winter,
 * Mar-May spring, Jun-Aug summer, Sep-Nov autumn.
 */
export function seasonForDate(date: Date, timeZone = 'UTC'): Season {
  const month = Number(new Intl.DateTimeFormat('en-US', { timeZone, month: 'numeric' }).format(date));
  if (month === 12 || month <= 2) return 'winter';
  if (month <= 5) return 'spring';
  if (month <= 8) return 'summer';
  return 'autumn';
}

export interface SeasonDTO {
  season: Season;
  /** true = following the calendar; false = set by hand with `npm run season`. */
  auto: boolean;
}
