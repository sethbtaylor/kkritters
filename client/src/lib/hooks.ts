import { useEffect, useMemo, useState } from 'react';
import { computeStats, getMood, type PetDTO } from '@kk/shared';
import { useCatalog } from '../api/hooks.ts';

/** Current time, re-rendering every `intervalMs`. */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/**
 * Animates a pet's stats between server fetches using the same decay math as the server.
 * Display only: the server recomputes from its own clock on every action.
 */
export function useLiveStats(pet: PetDTO) {
  const { data: catalog } = useCatalog();
  const now = useNow(5000);
  const receivedAt = useMemo(() => Date.now(), [pet]);
  if (!catalog) return { stats: pet.stats, mood: pet.mood };
  const rules = catalog.game.stats;
  const extra = pet.sick ? catalog.health.sickness.extraHealthDecayPerHour : 0;
  const stats = computeStats(pet.stats, now - receivedAt, rules, extra);
  return { stats, mood: pet.sick ? ('sick' as const) : getMood(stats, rules.moodThresholds) };
}

/**
 * Milliseconds until a server timestamp (0 if passed or null), ticking every second.
 * Measured against the server's clock (`serverNow`), so a device with the wrong time
 * still shows the right countdown.
 */
export function useCountdown(until: string | null, serverNow: string) {
  const now = useNow(1000);
  const receivedAt = useMemo(() => Date.now(), [serverNow]);
  if (!until) return 0;
  const remainingAtReceipt = new Date(until).getTime() - new Date(serverNow).getTime();
  return Math.max(0, remainingAtReceipt - (now - receivedAt));
}
