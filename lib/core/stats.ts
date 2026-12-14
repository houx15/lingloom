import { buildDeck } from "../deck";
import type { AppState, DoneByDate } from "../store";
import { estimateMinutes, reviewCardBudget } from "./sizing";
import { computeStreaks } from "./streak";
import type { LangCode } from "../types";

export type DayActivity = {
  date: string;
  minutes: Record<LangCode, number>;
  sessions: number;
  newWords: number;
  reviews: number;
};

export type MilestoneKey =
  | "m_firstText"
  | "m_100"
  | "m_300"
  | "m_500"
  | "m_1000"
  | "m_firstChat"
  | "m_stage1";

type ActivityStatsState = Pick<
  AppState,
  "cards" | "customWords" | "doneByDate" | "langs" | "library" | "wordStatus"
>;

export type StatsState = ActivityStatsState &
  Pick<AppState, "anchor" | "silent"> & {
    canDo: Record<LangCode, { theme: number }[]>;
  };

const SESSION_KINDS = ["A", "B", "C"] as const;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = DAY_MS * 7;

export function localDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function weekdayOfKey(key: string): number {
  return new Date(`${key}T00:00:00Z`).getUTCDay();
}

function utcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function dayMinutes(day: DoneByDate, code: LangCode): number {
  if (day.minutesByLang) return day.minutesByLang[code] ?? 0;
  const languages = new Set(SESSION_KINDS.flatMap((kind) => day[kind] ?? []));
  return languages.size === 1 && languages.has(code) ? day.minutes ?? 0 : 0;
}

export function studiedOn(day: DoneByDate | undefined, lang: LangCode | "all"): boolean {
  if (!day) return false;
  const hasSession = SESSION_KINDS.some((kind) =>
    lang === "all" ? (day[kind]?.length ?? 0) > 0 : day[kind]?.includes(lang),
  );
  const minutes = lang === "all"
    ? day.minutesByLang ? sumValues(day.minutesByLang) : day.minutes ?? 0
    : dayMinutes(day, lang);
  const reviews = lang === "all" ? sumValues(day.reviewsByLang) : day.reviewsByLang?.[lang] ?? 0;
  const newWords = lang === "all" ? sumValues(day.newWordsByLang) : day.newWordsByLang?.[lang] ?? 0;
  return hasSession || minutes > 0 || reviews > 0 || newWords > 0;
}

function sumValues(values?: Partial<Record<LangCode, number>>): number {
  return Object.values(values ?? {}).reduce<number>((sum, value) => sum + (value ?? 0), 0);
}

export function streakFor(
  doneByDate: Record<string, DoneByDate>,
  lang: LangCode | "all",
  today: Date,
) {
  const endKey = localDateKey(today);
  const startKey = Object.keys(doneByDate).filter((key) => key <= endKey).sort()[0];
  if (!startKey) return { current: 0, longest: 0, restUsed: 0 };

  const start = new Date(`${startKey}T00:00:00Z`);
  const end = new Date(`${endKey}T00:00:00Z`);
  const count = Math.floor((end.getTime() - start.getTime()) / DAY_MS) + 1;
  const days = Array.from({ length: count }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(date.getUTCDate() + index);
    return studiedOn(doneByDate[dateKey(date)], lang);
  });
  return computeStreaks(days, weekdayOfKey(startKey));
}

function languageState(code: LangCode, state: ActivityStatsState) {
  return state.langs.find((lang) => lang.code === code);
}

function reviewTotals(
  doneByDate: Record<string, DoneByDate>,
  code: LangCode,
  days: number,
  today: Date,
) {
  const end = utcDay(today);
  let reviews = 0;
  let reviewsOk = 0;
  for (let offset = days - 1; offset >= 0; offset--) {
    const date = new Date(end);
    date.setUTCDate(date.getUTCDate() - offset);
    const day = doneByDate[dateKey(date)];
    reviews += day?.reviewsByLang?.[code] ?? 0;
    reviewsOk += day?.reviewsOkByLang?.[code] ?? 0;
  }
  return { reviews, reviewsOk };
}

export function activityFromDone(
  doneByDate: Record<string, DoneByDate>,
  days: number,
  today = new Date(),
): DayActivity[] {
  const end = utcDay(today);
  const count = Math.max(0, Math.floor(days));
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(end);
    date.setUTCDate(date.getUTCDate() - (count - 1 - index));
    const key = dateKey(date);
    const day = doneByDate[key] ?? {};
    return {
      date: key,
      minutes: {
        ja: dayMinutes(day, "ja"),
        es: dayMinutes(day, "es"),
        fr: dayMinutes(day, "fr"),
      },
      sessions: SESSION_KINDS.filter((kind) => (day[kind]?.length ?? 0) > 0).length,
      newWords: sumValues(day.newWordsByLang),
      reviews: sumValues(day.reviewsByLang),
    };
  });
}

export function weeklyMinutes(
  doneByDate: Record<string, DoneByDate>,
  code: LangCode,
  weeks = 12,
  today = new Date(),
): number[] {
  const count = Math.max(0, Math.floor(weeks));
  if (count === 0) return [];
  const end = utcDay(today);
  const weekStart = new Date(end);
  weekStart.setUTCDate(weekStart.getUTCDate() - ((weekStart.getUTCDay() + 6) % 7));
  const start = new Date(weekStart);
  start.setUTCDate(start.getUTCDate() - (count - 1) * 7);
  const result = Array.from({ length: count }, () => 0);
  for (const [key, day] of Object.entries(doneByDate)) {
    const date = new Date(`${key}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date < start || date > end) continue;
    const index = Math.floor((date.getTime() - start.getTime()) / WEEK_MS);
    if (index >= 0 && index < count) result[index] += dayMinutes(day, code);
  }
  return result;
}

export function langStats(
  code: LangCode,
  state: StatsState,
  today = new Date(),
  now = new Date(),
) {
  const statusEntries = Object.entries(state.wordStatus).filter(([key]) => key.startsWith(`${code}:`));
  const mastered = statusEntries.filter(([, status]) => status === "mastered").length;
  const learning = statusEntries.filter(([, status]) => status === "learning").length;
  const due = buildDeck(
    code,
    state.wordStatus,
    state.silent,
    Infinity,
    now,
    state.cards,
    state.customWords,
  ).length;
  const sessionCards = Math.min(due, reviewCardBudget(state.anchor));
  const reviewStats = reviewTotals(state.doneByDate, code, 30, today);
  const currentTheme = languageState(code, state)?.theme ?? 1;
  const minutesWeek = weeklyMinutes(state.doneByDate, code, 1, today)[0] ?? 0;
  const minutesTotal = Object.values(state.doneByDate).reduce(
    (sum, day) => sum + dayMinutes(day, code),
    0,
  );
  return {
    mastered,
    learning,
    due,
    sessionCards,
    dueMinutes: estimateMinutes(sessionCards),
    themesDone: currentTheme - 1,
    canDo: state.canDo[code].filter((item) => item.theme < currentTheme).length,
    reviews30: reviewStats.reviews,
    accuracy30: reviewStats.reviews === 0 ? null : reviewStats.reviewsOk / reviewStats.reviews,
    minutesWeek,
    minutesTotal,
    textsRead: state.library.filter((entry) => entry.lang === code).length,
  };
}

export function themeProgress(code: LangCode, state: ActivityStatsState, now = new Date()) {
  const currentTheme = languageState(code, state)?.theme ?? 1;
  const reviewStats = reviewTotals(state.doneByDate, code, 10, now);
  const prefix = `${code}:`;
  const nonNewWordIds = new Set(
    Object.entries(state.wordStatus)
      .filter(([key, status]) => key.startsWith(prefix) && status !== "new")
      .map(([key]) => key.slice(prefix.length)),
  );
  const reviewedWordIds = new Set(
    state.cards.filter((card) => card.lang === code).map((card) => card.wordId),
  );
  for (const word of state.customWords) {
    if (word.lang === code && word.sourceWordId && reviewedWordIds.has(word.id)) {
      reviewedWordIds.add(word.sourceWordId);
    }
  }
  const reviewedWords = [...nonNewWordIds].filter((id) => reviewedWordIds.has(id)).length;
  return {
    textsDone: state.library.filter((entry) => entry.lang === code && entry.theme === currentTheme).length,
    last10Accuracy: reviewStats.reviews === 0 ? 0 : reviewStats.reviewsOk / reviewStats.reviews,
    reviewedNewWordRatio: Math.min(1, reviewedWords / Math.max(1, nonNewWordIds.size)),
  };
}

export function milestones(
  code: LangCode,
  state: ActivityStatsState,
  stage1Count: number,
): { key: MilestoneKey; reached: boolean; progress?: [number, number] }[] {
  const prefix = `${code}:`;
  const mastered = Object.entries(state.wordStatus).filter(
    ([key, status]) => key.startsWith(prefix) && status === "mastered",
  ).length;
  const currentTheme = languageState(code, state)?.theme ?? 1;
  const textReached = state.library.some((entry) => entry.lang === code);
  const chatReached = Object.values(state.doneByDate).some((day) => (day.chatsByLang?.[code] ?? 0) > 0);
  const countMilestone = (target: number) => ({
    reached: mastered >= target,
    progress: [Math.min(mastered, target), target] as [number, number],
  });
  return [
    { key: "m_firstText", reached: textReached },
    { key: "m_100", ...countMilestone(100) },
    { key: "m_300", ...countMilestone(300) },
    { key: "m_500", ...countMilestone(500) },
    { key: "m_1000", ...countMilestone(1000) },
    { key: "m_firstChat", reached: chatReached },
    { key: "m_stage1", reached: currentTheme > stage1Count },
  ];
}
