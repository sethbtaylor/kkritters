/** The calendar day ("2026-11-02") in the given timezone, used to reset daily limits at local midnight. */
export function dayKey(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
