import type { LangCode } from "./types";

/** Deterministic pseudo-random so the prototype looks the same on every load. */
function rand(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

export type DayActivity = { date: string; minutes: Record<LangCode, number>; sessions: number; newWords: number; reviews: number };

export function buildActivity(days = 364, todayMinutes = 0, active: LangCode[] = ["ja", "es", "fr"]): DayActivity[] {
  const r = rand(42);
  const out: DayActivity[] = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const startedAgo = 120; // the learner started ~4 months ago
    const studied = i < startedAgo && r() > 0.22;
    const m = (lang: LangCode, w: number) => (studied && active.includes(lang) && r() < w ? Math.round(6 + r() * 22) : 0);
    const minutes = i === 0 ? { ja: todayMinutes, es: 0, fr: 0 } : { ja: m("ja", 0.9), es: m("es", 0.5), fr: m("fr", 0.25) };
    const total = minutes.ja + minutes.es + minutes.fr;
    out.push({
      date: d.toISOString().slice(0, 10),
      minutes,
      sessions: total === 0 ? 0 : Math.max(1, Math.round(total / 10)),
      newWords: total === 0 ? 0 : Math.round(total / 3),
      reviews: total === 0 ? 0 : Math.round(total * 2.2),
    });
  }
  return out;
}

export const BASE_STATS: Record<LangCode, { mastered: number; learning: number; themesDone: number; canDo: number; due: number; weekly: number[] }> = {
  ja: { mastered: 126, learning: 88, themesDone: 5, canDo: 2, due: 34, weekly: [0, 6, 14, 25, 33, 45, 58, 66, 79, 88, 97, 104, 112, 117, 121, 126] },
  es: { mastered: 84, learning: 61, themesDone: 6, canDo: 2, due: 22, weekly: [0, 0, 0, 4, 9, 15, 22, 30, 36, 44, 51, 58, 66, 72, 79, 84] },
  fr: { mastered: 41, learning: 37, themesDone: 6, canDo: 1, due: 9, weekly: [0, 0, 0, 0, 0, 0, 3, 7, 11, 15, 19, 24, 28, 33, 37, 41] },
};

export const THEME_PROGRESS: Record<LangCode, { textsDone: number; last10Accuracy: number; reviewedNewWordRatio: number }> = {
  ja: { textsDone: 2, last10Accuracy: 0.8, reviewedNewWordRatio: 0.64 },
  es: { textsDone: 3, last10Accuracy: 0.9, reviewedNewWordRatio: 0.75 },
  fr: { textsDone: 1, last10Accuracy: 0.7, reviewedNewWordRatio: 0.4 },
};
