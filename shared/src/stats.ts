// Pure stat math. The server uses this as the source of truth; the client only uses it
// to animate bars between fetches. Every stat is "higher is better" (hunger 100 = well fed).

export const STAT_KEYS = ['hunger', 'happiness', 'health'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type PetStats = Record<StatKey, number>;
export type StatEffects = Partial<PetStats>;

export interface StatRules {
  max: number;
  decayPerHour: PetStats;
  /** Below this hunger, health drains at an extra rate. */
  starvingThreshold: number;
  starvingHealthDecayPerHour: number;
  moodThresholds: { sick: number; sad: number; happy: number };
}

export type Mood = 'happy' | 'okay' | 'sad' | 'sick';

const HOUR_MS = 3_600_000;

const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n));

/**
 * Stats after `elapsedMs` of decay. Closed form, so it works for any gap
 * (a minute or a month) without running timers. `extraHealthDecayPerHour` is for sick pets.
 */
export function computeStats(stats: PetStats, elapsedMs: number, rules: StatRules, extraHealthDecayPerHour = 0): PetStats {
  const hours = Math.max(0, elapsedMs) / HOUR_MS;
  const { hunger: hungerRate, happiness: happinessRate, health: healthRate } = rules.decayPerHour;

  // Hunger falls linearly, so we can solve for when it crossed the starving threshold.
  let starvingHours: number;
  if (stats.hunger <= rules.starvingThreshold) starvingHours = hours;
  else if (hungerRate <= 0) starvingHours = 0;
  else starvingHours = Math.max(0, hours - (stats.hunger - rules.starvingThreshold) / hungerRate);

  return {
    hunger: clamp(stats.hunger - hungerRate * hours, rules.max),
    happiness: clamp(stats.happiness - happinessRate * hours, rules.max),
    health: clamp(
      stats.health - (healthRate + extraHealthDecayPerHour) * hours - rules.starvingHealthDecayPerHour * starvingHours,
      rules.max,
    ),
  };
}

export function applyEffects(stats: PetStats, effects: StatEffects, max: number): PetStats {
  return {
    hunger: clamp(stats.hunger + (effects.hunger ?? 0), max),
    happiness: clamp(stats.happiness + (effects.happiness ?? 0), max),
    health: clamp(stats.health + (effects.health ?? 0), max),
  };
}

export function getMood(stats: PetStats, thresholds: StatRules['moodThresholds']): Mood {
  if (stats.health < thresholds.sick) return 'sick';
  if (stats.hunger < thresholds.sad || stats.happiness < thresholds.sad) return 'sad';
  if ((stats.hunger + stats.happiness + stats.health) / 3 >= thresholds.happy) return 'happy';
  return 'okay';
}
