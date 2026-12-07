import { afterEach, describe, expect, it } from 'vitest';
import { seasonForDate } from '@kk/shared';
import { clock } from '../src/lib/clock.ts';
import { getSeason, setSeason } from '../src/services/season.ts';

afterEach(async () => {
  await setSeason('auto');
  clock.reset();
});

describe('seasons', () => {
  it('follows the calendar by month', () => {
    const at = (iso: string) => seasonForDate(new Date(iso), 'UTC');
    expect(at('2026-01-15T12:00:00Z')).toBe('winter');
    expect(at('2026-03-01T12:00:00Z')).toBe('spring');
    expect(at('2026-07-04T12:00:00Z')).toBe('summer');
    expect(at('2026-11-08T12:00:00Z')).toBe('autumn');
    expect(at('2026-12-01T12:00:00Z')).toBe('winter');
  });

  it('uses the game clock when nobody has set a season', async () => {
    clock.setNow(new Date('2026-07-15T12:00:00Z'));
    expect(await getSeason()).toEqual({ season: 'summer', auto: true });
    clock.setNow(new Date('2026-01-15T12:00:00Z'));
    expect(await getSeason()).toEqual({ season: 'winter', auto: true });
  });

  it('can be set by hand and put back on the calendar', async () => {
    clock.setNow(new Date('2026-07-15T12:00:00Z'));
    expect(await setSeason('winter')).toEqual({ season: 'winter', auto: false });
    expect(await getSeason()).toEqual({ season: 'winter', auto: false });
    expect(await setSeason('spring')).toEqual({ season: 'spring', auto: false });
    expect(await setSeason('auto')).toEqual({ season: 'summer', auto: true });
  });
});
