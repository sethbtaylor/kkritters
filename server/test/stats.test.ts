import { describe, expect, it } from 'vitest';
import { applyEffects, computeStats, getMood, type StatRules } from '@kk/shared';

const HOUR = 3_600_000;
const rules: StatRules = {
  max: 100,
  decayPerHour: { hunger: 4, happiness: 2, health: 1 },
  starvingThreshold: 20,
  starvingHealthDecayPerHour: 3,
  moodThresholds: { sick: 25, sad: 25, happy: 70 },
};
const full = { hunger: 80, happiness: 80, health: 80 };

describe('computeStats', () => {
  it('decays each stat linearly with elapsed time', () => {
    expect(computeStats(full, 5 * HOUR, rules)).toEqual({ hunger: 60, happiness: 70, health: 75 });
  });

  it('never drops below zero, even after a very long absence', () => {
    expect(computeStats(full, 1000 * HOUR, rules)).toEqual({ hunger: 0, happiness: 0, health: 0 });
  });

  it('treats negative elapsed time (clock skew) as no time passing', () => {
    expect(computeStats(full, -5 * HOUR, rules)).toEqual(full);
  });

  it('only applies the starving penalty after hunger crosses the threshold', () => {
    // Hunger 40 falls at 4/h and crosses 20 after 5h, so 3 of the 8 hours are "starving".
    const after = computeStats({ ...full, hunger: 40 }, 8 * HOUR, rules);
    expect(after.health).toBeCloseTo(80 - 8 * 1 - 3 * 3);
  });

  it('applies the full penalty when the pet was already starving', () => {
    const after = computeStats({ ...full, hunger: 10 }, 2 * HOUR, rules);
    expect(after.health).toBeCloseTo(80 - 2 * 1 - 2 * 3);
  });

  it('gives the same answer whether computed in one step or several', () => {
    const start = { hunger: 50, happiness: 90, health: 70 };
    const oneStep = computeStats(start, 20 * HOUR, rules);
    const twoSteps = computeStats(computeStats(start, 7 * HOUR, rules), 13 * HOUR, rules);
    expect(twoSteps.hunger).toBeCloseTo(oneStep.hunger);
    expect(twoSteps.happiness).toBeCloseTo(oneStep.happiness);
    expect(twoSteps.health).toBeCloseTo(oneStep.health);
  });
});

describe('applyEffects', () => {
  it('adds effects and clamps to the max', () => {
    expect(applyEffects(full, { hunger: 50, health: 5 }, 100)).toEqual({ hunger: 100, happiness: 80, health: 85 });
  });
});

describe('getMood', () => {
  it('reports sick before sad, and happy when everything is high', () => {
    expect(getMood({ hunger: 10, happiness: 10, health: 10 }, rules.moodThresholds)).toBe('sick');
    expect(getMood({ hunger: 10, happiness: 90, health: 90 }, rules.moodThresholds)).toBe('sad');
    expect(getMood({ hunger: 90, happiness: 90, health: 90 }, rules.moodThresholds)).toBe('happy');
    expect(getMood({ hunger: 50, happiness: 50, health: 50 }, rules.moodThresholds)).toBe('okay');
  });
});
