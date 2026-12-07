export type Anchor = 5 | 10 | 15;

/** §4.1 — content volume scales with the anchor (10 min = 1.0). */
export function sessionSize(anchor: Anchor) {
  const k = anchor / 10;
  return {
    newWords: Math.max(2, Math.round(6 * k)),
    sentences: [Math.max(2, Math.round(3 * k)), Math.max(3, Math.round(6 * k))] as [number, number],
    exercises: anchor === 5 ? 2 : 3,
  };
}

/** F7 — trim a review session to the anchor using the user's measured seconds per card. */
export function reviewCardBudget(anchor: Anchor, secondsPerCard = 8): number {
  return Math.max(1, Math.floor((anchor * 60) / secondsPerCard));
}

export function estimateMinutes(cards: number, secondsPerCard = 8): number {
  return Math.max(1, Math.round((cards * secondsPerCard) / 60));
}
