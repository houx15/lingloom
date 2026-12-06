export type SessionType = "A" | "B" | "C";

/** §4.2 — recommendation within a language. */
export function recommendSession(opts: {
  dueReviewMinutes: number;
  anchorMinutes: number;
  doneToday: { A: boolean; B: boolean };
}): SessionType {
  if (opts.doneToday.A && opts.doneToday.B) return "C";
  if (!opts.doneToday.B && opts.dueReviewMinutes >= opts.anchorMinutes * 0.6) return "B";
  if (!opts.doneToday.A) return "A";
  return "B";
}

/** §4.2 — rotate between main-track languages by day unless one is pinned. */
export function suggestLanguage<T extends string>(mainLangs: T[], dayIndex: number, pinned?: T): T | undefined {
  if (pinned && mainLangs.includes(pinned)) return pinned;
  if (mainLangs.length === 0) return undefined;
  return mainLangs[dayIndex % mainLangs.length];
}
