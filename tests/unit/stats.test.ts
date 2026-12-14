import { afterEach, describe, expect, it } from "vitest";
import { WORDS } from "@/lib/content";
import { CAN_DO } from "@/lib/content/themes";
import { createEmptyCard } from "@/lib/core/fsrs";
import {
  activityFromDone,
  langStats,
  localDateKey,
  milestones,
  streakFor,
  studiedOn,
  themeProgress,
  weekdayOfKey,
  weeklyMinutes,
  type StatsState,
} from "@/lib/core/stats";
import { useApp, todayKey, type DoneByDate, type StoredCard } from "@/lib/store";
import { activityFromRows, activityRows, mergeLocalChatCounts } from "@/lib/sync";
import type { WordStatus } from "@/lib/types";

const statsState = (overrides: Partial<StatsState> = {}): StatsState => ({
  anchor: 10,
  cards: [],
  canDo: CAN_DO,
  customWords: [],
  doneByDate: {},
  langs: [{ code: "ja", mode: "main", dailyLimit: 10, theme: 1 }],
  library: [],
  silent: false,
  wordStatus: {},
  ...overrides,
});

describe("local study days", () => {
  it("formats local dates and reads weekdays from date keys", () => {
    expect(localDateKey(new Date(2026, 11, 13, 22, 0))).toBe("2026-12-13");
    expect(weekdayOfKey("2026-12-13")).toBe(0);
  });

  it("recognizes review-only, selected-language, and all-language study days", () => {
    expect(studiedOn({ reviewsByLang: { ja: 1 } }, "ja")).toBe(true);
    expect(studiedOn({ A: ["es"] }, "ja")).toBe(false);
    expect(studiedOn({ A: ["es"] }, "all")).toBe(true);
  });

  it("returns streaks across rest days and calendar weeks", () => {
    expect(streakFor({}, "ja", new Date("2026-12-13T12:00:00Z"))).toEqual({
      current: 0,
      longest: 0,
      restUsed: 0,
    });

    const coveredGap: Record<string, DoneByDate> = {
      "2026-12-07": { A: ["ja"] },
      "2026-12-10": { A: ["ja"] },
      "2026-12-11": { A: ["ja"] },
      "2026-12-12": { A: ["ja"] },
    };
    expect(streakFor(coveredGap, "ja", new Date("2026-12-13T12:00:00Z"))).toMatchObject({
      current: 4,
      longest: 4,
      restUsed: 2,
    });

    const threeDayGap: Record<string, DoneByDate> = {
      "2026-12-07": { A: ["ja"] },
      "2026-12-11": { A: ["ja"] },
      "2026-12-12": { A: ["ja"] },
      "2026-12-13": { A: ["ja"] },
    };
    expect(streakFor(threeDayGap, "ja", new Date("2026-12-13T12:00:00Z"))).toMatchObject({
      current: 3,
      longest: 3,
      restUsed: 0,
    });

    const acrossMonday: Record<string, DoneByDate> = {
      "2026-12-07": { A: ["ja"] },
      "2026-12-10": { A: ["ja"] },
      "2026-12-11": { A: ["ja"] },
      "2026-12-12": { A: ["ja"] },
      "2026-12-13": { A: ["ja"] },
      "2026-12-14": { A: ["ja"] },
      "2026-12-16": { A: ["ja"] },
    };
    expect(streakFor(acrossMonday, "ja", new Date("2026-12-16T12:00:00Z"))).toMatchObject({
      current: 7,
      longest: 7,
      restUsed: 1,
    });
  });
});

describe("activityFromDone", () => {
  it("returns chronological days through today with per-language metrics", () => {
    const today = new Date("2025-01-15T15:00:00.000Z");
    const result = activityFromDone({
      "2025-01-13": {
        A: ["ja"],
        B: ["es"],
        minutesByLang: { ja: 12, es: 5 },
        newWordsByLang: { ja: 2, es: 1 },
        reviewsByLang: { ja: 4, es: 3 },
      },
      "2025-01-15": { A: ["fr"], minutes: 7 },
    }, 3, today);

    expect(result.map((day) => day.date)).toEqual(["2025-01-13", "2025-01-14", "2025-01-15"]);
    expect(result.at(-1)?.date).toBe("2025-01-15");
    expect(result[0]).toMatchObject({
      minutes: { ja: 12, es: 5, fr: 0 },
      sessions: 2,
      newWords: 3,
      reviews: 7,
    });
    expect(result[2]).toMatchObject({
      minutes: { ja: 0, es: 0, fr: 7 },
      sessions: 1,
    });
  });
});

describe("langStats", () => {
  it("counts statuses and only includes cards due now", () => {
    const now = new Date("2025-01-15T12:00:00.000Z");
    const words = Object.values(WORDS.es);
    const selected = words.filter((word) => word.id !== "pastel").slice(0, 2);
    const wordStatus: Record<string, WordStatus> = Object.fromEntries(
      words.map((word) => [`es:${word.sourceWordId ?? word.id}`, "new" as const]),
    );
    wordStatus[`es:${selected[0]!.sourceWordId ?? selected[0]!.id}`] = "learning";
    wordStatus[`es:${selected[1]!.sourceWordId ?? selected[1]!.id}`] = "mastered";
    const card = (wordId: string, type: StoredCard["type"], due: Date): StoredCard => ({
      id: `es:${type}:${wordId}`,
      lang: "es",
      wordId,
      type,
      lapses: 0,
      card: { ...createEmptyCard(now), due },
    });
    const state = statsState({
      anchor: 5,
      langs: [{ code: "es", mode: "main", dailyLimit: 10, theme: 3 }],
      wordStatus,
      cards: [
        card(selected[0]!.id, "R1", new Date(now.getTime() - 1_000)),
        card(selected[1]!.id, "R1", new Date(now.getTime() + 60_000)),
        card("pastel", "E", new Date(now.getTime() + 60_000)),
      ],
    });

    expect(langStats("es", state, now, now)).toMatchObject({
      mastered: 1,
      learning: 1,
      due: 1,
      sessionCards: 1,
      dueMinutes: 1,
      themesDone: 2,
    });
  });

  it("uses the current clock to include cards due later today", () => {
    const today = new Date("2025-01-15T00:00:00.000Z");
    const dueAt = new Date("2025-01-15T15:00:00.000Z");
    const word = Object.values(WORDS.ja)[0]!;
    const errorWord = WORDS.ja.kissaten!;
    const statusId = word.sourceWordId ?? word.id;
    const wordStatus: Record<string, WordStatus> = Object.fromEntries(
      Object.values(WORDS.ja).map((item) => [`ja:${item.sourceWordId ?? item.id}`, "new" as const]),
    );
    wordStatus[`ja:${statusId}`] = "learning";
    const state = statsState({
      langs: [{ code: "ja", mode: "main", dailyLimit: 10, theme: 1 }],
      wordStatus,
      cards: [
        {
          id: `ja:R1:${word.id}`,
          lang: "ja",
          wordId: word.id,
          type: "R1",
          lapses: 0,
          card: { ...createEmptyCard(today), due: dueAt },
        },
        {
          id: `ja:E:${errorWord.id}`,
          lang: "ja",
          wordId: errorWord.id,
          type: "E",
          lapses: 0,
          card: { ...createEmptyCard(today), due: new Date("2025-01-15T20:00:00.000Z") },
        },
      ],
    });

    expect(langStats("ja", state, today, new Date("2025-01-15T14:00:00.000Z")).due).toBe(0);
    expect(langStats("ja", state, today, new Date("2025-01-15T16:00:00.000Z")).due).toBe(1);
  });
});

describe("themeProgress", () => {
  it("uses current-theme texts, recent review accuracy, and distinct reviewed words", () => {
    const state = statsState({
      langs: [{ code: "ja", mode: "main", dailyLimit: 10, theme: 2 }],
      doneByDate: {
        "2025-01-05": { reviewsByLang: { ja: 99 }, reviewsOkByLang: { ja: 99 } },
        "2025-01-06": { reviewsByLang: { ja: 2 }, reviewsOkByLang: { ja: 1 } },
        "2025-01-15": { reviewsByLang: { ja: 3 }, reviewsOkByLang: { ja: 3 } },
      },
      library: [
        { id: "1", textId: "a", lang: "ja", topic: "", date: "", theme: 2, newWords: 0 },
        { id: "2", textId: "b", lang: "ja", topic: "", date: "", theme: 2, newWords: 0 },
        { id: "3", textId: "c", lang: "ja", topic: "", date: "", theme: 1, newWords: 0 },
        { id: "4", textId: "d", lang: "es", topic: "", date: "", theme: 2, newWords: 0 },
      ],
      wordStatus: {
        "ja:a": "mastered",
        "ja:b": "learning",
        "ja:c": "mastered",
        "ja:d": "new",
      },
      cards: [
        { id: "ja:R1:a", lang: "ja", wordId: "a", type: "R1", lapses: 0, card: createEmptyCard() },
        { id: "ja:R2:a", lang: "ja", wordId: "a", type: "R2", lapses: 0, card: createEmptyCard() },
        { id: "ja:R1:b", lang: "ja", wordId: "b", type: "R1", lapses: 0, card: createEmptyCard() },
      ],
    });

    expect(themeProgress("ja", state, new Date("2025-01-15T12:00:00.000Z"))).toEqual({
      textsDone: 2,
      last10Accuracy: 0.8,
      reviewedNewWordRatio: 2 / 3,
    });
  });

  it("does not count a reviewed card for an unrelated word", () => {
    const state = statsState({
      langs: [{ code: "ja", mode: "main", dailyLimit: 10, theme: 2 }],
      wordStatus: { "ja:known": "mastered" },
      cards: [{
        id: "ja:R1:other",
        lang: "ja",
        wordId: "other",
        type: "R1",
        lapses: 0,
        card: createEmptyCard(),
      }],
    });

    expect(themeProgress("ja", state).reviewedNewWordRatio).toBe(0);
  });

  it("maps generated-word review cards to their source word status", () => {
    const state = statsState({
      wordStatus: { "ja:src-1": "learning" },
      customWords: [{
        id: "uuid-1",
        lang: "ja",
        sourceWordId: "src-1",
        s: "generated word",
        addedAt: 0,
      }],
      cards: [{
        id: "ja:R1:uuid-1",
        lang: "ja",
        wordId: "uuid-1",
        type: "R1",
        lapses: 0,
        card: createEmptyCard(),
      }],
    });

    expect(themeProgress("ja", state).reviewedNewWordRatio).toBe(1);
  });
});

describe("milestones", () => {
  it("reports reached learner milestones and capped progress", () => {
    const wordStatus = Object.fromEntries(
      Array.from({ length: 137 }, (_, index) => [`ja:word-${index}`, "mastered" as const]),
    );
    const result = milestones("ja", statsState({
      langs: [{ code: "ja", mode: "main", dailyLimit: 10, theme: 3 }],
      library: [{ id: "1", textId: "text", lang: "ja", topic: "coffee", date: "2026-12-01", theme: 2, newWords: 3 }],
      wordStatus,
      doneByDate: { "2026-12-02": { C: ["ja"], chatsByLang: { ja: 1 } } },
    }), 2);

    expect(result).toEqual([
      { key: "m_firstText", reached: true },
      { key: "m_100", reached: true, progress: [100, 100] },
      { key: "m_300", reached: false, progress: [137, 300] },
      { key: "m_500", reached: false, progress: [137, 500] },
      { key: "m_1000", reached: false, progress: [137, 1000] },
      { key: "m_firstChat", reached: true },
      { key: "m_stage1", reached: true },
    ]);
  });

  it("does not treat other C sessions as an AI conversation", () => {
    const result = milestones("ja", statsState({
      doneByDate: { "2026-12-02": { C: ["ja"] } },
    }), 2);
    expect(result.find(({ key }) => key === "m_firstChat")?.reached).toBe(false);
  });
});

describe("weeklyMinutes", () => {
  it("returns oldest-to-newest Monday-based weekly totals", () => {
    expect(weeklyMinutes({
      "2025-01-06": { minutesByLang: { ja: 5 } },
      "2025-01-12": { minutesByLang: { ja: 7 } },
      "2025-01-13": { minutesByLang: { ja: 3 } },
      "2025-01-16": { minutesByLang: { ja: 100 } },
    }, "ja", 2, new Date("2025-01-15T12:00:00.000Z"))).toEqual([12, 3]);
  });
});

describe("activity store actions", () => {
  afterEach(() => useApp.getState().reset());

  it("records total and successful reviews plus saved new words", () => {
    useApp.getState().recordReview("ja", false);
    useApp.getState().recordReview("ja", true);
    useApp.getState().recordNewWords("ja", 2);
    useApp.getState().recordNewWords("es", 3);

    expect(useApp.getState().doneByDate[todayKey()]).toMatchObject({
      reviewsByLang: { ja: 2 },
      reviewsOkByLang: { ja: 1 },
      newWordsByLang: { ja: 2, es: 3 },
    });
  });

  it("records AI conversation counts by language", () => {
    useApp.getState().recordChat("ja");
    useApp.getState().recordChat("ja");
    useApp.getState().recordChat("es");

    expect(useApp.getState().doneByDate[todayKey()]?.chatsByLang).toEqual({ ja: 2, es: 1 });
  });
});

describe("activity sync conversion", () => {
  it("round-trips per-language review, success, and new-word totals", () => {
    const date = "2025-01-15";
    const rows = activityRows("user", {
      [date]: {
        reviewsByLang: { ja: 2 },
        reviewsOkByLang: { es: 1 },
        newWordsByLang: { fr: 3 },
      },
    });

    expect(rows).toEqual([
      {
        user_id: "user",
        date,
        language: "ja",
        kinds: [],
        minutes: 0,
        sessions: 0,
        new_words: 0,
        reviews: 2,
        reviews_ok: 0,
      },
      {
        user_id: "user",
        date,
        language: "es",
        kinds: [],
        minutes: 0,
        sessions: 0,
        new_words: 0,
        reviews: 0,
        reviews_ok: 1,
      },
      {
        user_id: "user",
        date,
        language: "fr",
        kinds: [],
        minutes: 0,
        sessions: 0,
        new_words: 3,
        reviews: 0,
        reviews_ok: 0,
      },
    ]);
    const restored = activityFromRows(rows)[date]!;
    expect(restored.reviewsByLang).toEqual({ ja: 2 });
    expect(restored.reviewsOkByLang).toEqual({ es: 1 });
    expect(restored.newWordsByLang).toEqual({ fr: 3 });
  });

  it("preserves local-only chat counts when merging cloud activity", () => {
    const date = "2025-01-15";
    const remote = activityFromRows([{ date, language: "ja", kinds: ["C"], minutes: 10 }]);
    const merged = mergeLocalChatCounts(remote, {
      [date]: { chatsByLang: { ja: 2 } },
      "2025-01-14": { chatsByLang: { es: 1 } },
    });

    expect(merged[date]).toMatchObject({ C: ["ja"], chatsByLang: { ja: 2 } });
    expect(merged["2025-01-14"]?.chatsByLang).toEqual({ es: 1 });
  });
});
