import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card, type Grade } from "ts-fsrs";

export const scheduler = fsrs(generatorParameters({ request_retention: 0.9, enable_fuzz: false }));
export { Rating, State, createEmptyCard };
export type { Card, Grade };

export const GRADES: Grade[] = [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy];

// A schedule received from a faster device can appear to be in the future.
// FSRS rejects a negative elapsed day. Clamp only its input, keeping the
// actual rating time and advancing the observed schedule as usual.
function schedulingBase(card: Card, now: Date): Card {
  return timestamp(card.last_review) > now.getTime() ? { ...card, last_review: now } : card;
}

export function preview(card: Card, now: Date) {
  const rec = scheduler.repeat(schedulingBase(card, now), now);
  return GRADES.map((g) => ({ grade: g, card: rec[g].card, due: rec[g].card.due }));
}

export function review(card: Card, grade: Grade, now: Date): Card {
  return scheduler.next(schedulingBase(card, now), now, grade).card;
}

export function formatInterval(from: Date, to: Date, ui: "zh" | "en"): string {
  const mins = Math.max(1, Math.round((to.getTime() - from.getTime()) / 60000));
  if (mins < 60) return ui === "zh" ? `${mins} 分钟` : `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return ui === "zh" ? `${hours} 小时` : `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 31) return ui === "zh" ? `${days} 天` : `${days}d`;
  const months = Math.round(days / 30);
  return ui === "zh" ? `${months} 个月` : `${months}mo`;
}

/** Milliseconds of a card timestamp. In memory it is a Date; after storage or the cloud it is a string. */
export function timestamp(value: string | Date | undefined): number {
  if (!value) return 0;
  return value instanceof Date ? value.getTime() : Date.parse(String(value)) || 0;
}

/** "Mastered" = stability ≥ 21 days (§1.1). */
export const isMastered = (c: Card) => c.stability >= 21;
