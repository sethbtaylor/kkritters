// All game logic reads time from here so tests can move "now" forward without waiting.
let offsetMs = 0;

export const clock = {
  now: () => new Date(Date.now() + offsetMs),
  advance(ms: number) {
    offsetMs += ms;
  },
  /** Pretend it is this moment (tests that care about the time of day). */
  setNow(date: Date) {
    offsetMs = date.getTime() - Date.now();
  },
  reset() {
    offsetMs = 0;
  },
};

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;
