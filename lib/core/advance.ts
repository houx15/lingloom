/** §5.3 — suggest moving to the next theme only when all three conditions hold. */
export function canAdvanceTheme(s: { textsDone: number; last10Accuracy: number; reviewedNewWordRatio: number }) {
  const checks = {
    texts: s.textsDone >= 3,
    accuracy: s.last10Accuracy >= 0.8,
    words: s.reviewedNewWordRatio >= 0.7,
  };
  return { ok: checks.texts && checks.accuracy && checks.words, checks };
}
