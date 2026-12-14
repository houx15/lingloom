/**
 * F12a — streaks with a rest-day allowance: up to `restPerWeek` missed days per ISO week
 * don't break the streak. `days` is a chronological list of booleans (true = studied), last = today.
 * Today not yet studied does not break the streak.
 */
export function computeStreaks(days: boolean[], startWeekday = 1, restPerWeek = 2) {
  let current = 0;
  let longest = 0;
  let run = 0;
  let restUsed = 0;
  let weekday = startWeekday; // 0=Sun..6=Sat for days[0]
  const n = days.length;
  for (let i = 0; i < n; i++) {
    if (weekday === 1) restUsed = 0;
    if (days[i]) {
      run += 1;
    } else if (i === n - 1) {
      // today pending
    } else if (run > 0 && restUsed < restPerWeek) {
      restUsed += 1;
    } else {
      run = 0;
      restUsed = 0;
    }
    longest = Math.max(longest, run);
    weekday = (weekday + 1) % 7;
  }
  current = run;
  return { current, longest, restUsed: current > 0 ? restUsed : 0 };
}

/** F12a — five buckets: 0, 1–9, 10–19, 20–29, ≥30 minutes. */
export function heatLevel(minutes: number): 0 | 1 | 2 | 3 | 4 {
  if (minutes <= 0) return 0;
  if (minutes < 10) return 1;
  if (minutes < 20) return 2;
  if (minutes < 30) return 3;
  return 4;
}
