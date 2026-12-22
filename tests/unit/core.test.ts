import { describe, expect, it } from "vitest";
import { romajiToKana as toKana } from "@/lib/core/romaji";
import { recommendSession, suggestLanguage } from "@/lib/core/recommend";
import { computeStreaks, heatLevel } from "@/lib/core/streak";
import { advanceTheme, canAdvanceTheme } from "@/lib/core/advance";
import { judgeTyped } from "@/lib/core/answer";
import { shouldOfferMnemonic } from "@/lib/core/leech";
import { reviewCardBudget, sessionSize } from "@/lib/core/sizing";
import { placementStart } from "@/lib/content/placement";
import { buildDeck } from "@/lib/deck";
import { mockCorrect } from "@/lib/correct";
import { buildGeneratedFocus } from "@/lib/generate";
import { WORDS } from "@/lib/content";
import type { LangState, StoredCard } from "@/lib/store";
import type { WordStatus } from "@/lib/types";
import { createEmptyCard, fsrs, generatorParameters, Rating } from "ts-fsrs";
import { preview, review, scheduler } from "@/lib/core/fsrs";

describe("§4.2 recommendation (AC-F2.2)", () => {
  it("recommends B when due reviews take ≥ 60% of the anchor", () => {
    expect(recommendSession({ dueReviewMinutes: 6, anchorMinutes: 10, doneToday: { A: false, B: false } })).toBe("B");
  });
  it("recommends A otherwise", () => {
    expect(recommendSession({ dueReviewMinutes: 5, anchorMinutes: 10, doneToday: { A: false, B: false } })).toBe("A");
  });
  it("recommends C once A and B are done", () => {
    expect(recommendSession({ dueReviewMinutes: 9, anchorMinutes: 10, doneToday: { A: true, B: true } })).toBe("C");
    expect(recommendSession({ dueReviewMinutes: 0, anchorMinutes: 10, doneToday: { A: true, B: false } })).toBe("C");
  });
  it("keeps recommending the review while cards are still due", () => {
    expect(recommendSession({ dueReviewMinutes: 0, anchorMinutes: 10, doneToday: { A: true, B: true }, dueRemaining: 1 })).toBe("B");
    expect(recommendSession({ dueReviewMinutes: 0, anchorMinutes: 10, doneToday: { A: true, B: false }, dueRemaining: 3 })).toBe("B");
  });
  it("rotates languages by day unless pinned", () => {
    expect(suggestLanguage(["ja", "es"], 0)).toBe("ja");
    expect(suggestLanguage(["ja", "es"], 1)).toBe("es");
    expect(suggestLanguage(["ja", "es"], 1, "ja")).toBe("ja");
  });
});

describe("F12a streaks and heat buckets (AC-F12.2)", () => {
  it("buckets minutes into five levels", () => {
    expect([0, 1, 9, 10, 19, 20, 29, 30, 90].map(heatLevel)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
  it("two missed days per week do not break the streak", () => {
    // Mon..Sun: studied except Wed & Sat
    expect(computeStreaks([true, true, false, true, true, false, true], 1).current).toBe(5);
  });
  it("a third missed day in the same week breaks it", () => {
    expect(computeStreaks([true, false, false, false, true, true, true], 1).current).toBe(3);
  });
  it("allowance resets on Monday across weeks", () => {
    const wk = [true, true, false, true, true, false, true];
    expect(computeStreaks([...wk, ...wk], 1).current).toBe(10);
  });
  it("today not yet studied does not break the streak", () => {
    expect(computeStreaks([true, true, true, false], 1).current).toBe(3);
  });
  it("reports rest days used by the active run", () => {
    expect(computeStreaks([true, false, true], 1)).toMatchObject({
      current: 2,
      restUsed: 1,
    });
    expect(computeStreaks([false], 1).restUsed).toBe(0);
  });
});

describe("§5.3 theme advance (AC-5.4)", () => {
  const ok = { textsDone: 3, last10Accuracy: 0.8, reviewedNewWordRatio: 0.7 };
  it("passes only when all three hold", () => expect(canAdvanceTheme(ok).ok).toBe(true));
  it("fails on texts", () => expect(canAdvanceTheme({ ...ok, textsDone: 2 }).ok).toBe(false));
  it("fails on accuracy", () => expect(canAdvanceTheme({ ...ok, last10Accuracy: 0.79 }).ok).toBe(false));
  it("fails on words", () => expect(canAdvanceTheme({ ...ok, reviewedNewWordRatio: 0.69 }).ok).toBe(false));
  it("advances the selected language and leaves other languages unchanged", () => {
    const langs: LangState[] = [
      { code: "ja", mode: "main", dailyLimit: 10, theme: 2 },
      { code: "es", mode: "light", dailyLimit: 5, theme: 4 },
    ];
    const next = advanceTheme(langs, "ja", 10);

    expect(next[0]?.theme).toBe(3);
    expect(next[1]).toBe(langs[1]);
  });
  it("caps the selected language at the last theme", () => {
    const langs: LangState[] = [{ code: "ja", mode: "main", dailyLimit: 10, theme: 9 }];

    expect(advanceTheme(langs, "ja", 9)[0]?.theme).toBe(9);
  });
});

describe("F7 accent judging (AC-F7.5)", () => {
  it("missing accents are 'near'", () => expect(judgeTyped("cafeteria", "cafetería")).toBe("near"));
  it("wrong letters are wrong", () => expect(judgeTyped("cafetaria", "cafetería")).toBe("wrong"));
  it("exact is correct (case/punct-insensitive)", () => expect(judgeTyped("No me gusta el té", "No me gusta el té.")).toBe("correct"));
});

describe("review deck membership", () => {
  const studied: Record<string, WordStatus> = { "ja:nomu": "learning", "ja:maiasa": "learning", "ja:ie": "learning", "ja:kau": "learning" };

  it("does not quiz words the learner has not met, even when the sample dictionary calls them known", () => {
    expect(buildDeck("ja", {}, true, 8)).toEqual([]);
  });

  it("reviews words the learner marked and hides the ones marked new", () => {
    const deck = buildDeck("ja", { ...studied, "ja:nomu": "new" }, true, 100);
    expect(new Set(deck.map((card) => card.word.id))).toEqual(new Set(["maiasa", "ie", "kau"]));
  });

  it("keeps words that already have a scheduled card when their status is cleared", () => {
    const now = new Date("2026-12-06T12:00:00.000Z");
    const stored: StoredCard = { id: "ja:R1:nomu", lang: "ja", wordId: "nomu", type: "R1", lapses: 0, card: createEmptyCard(now) };
    const deck = buildDeck("ja", {}, true, 100, now, [stored]);
    expect(new Set(deck.map((card) => card.word.id))).toEqual(new Set(["nomu"]));
  });

  it("does not fabricate an error card for a sentence the learner never wrote", () => {
    expect(buildDeck("ja", { "ja:kissaten": "learning" }, true, 8).some((card) => card.type === "E")).toBe(false);
  });

  it("keeps serving an already scheduled error card with its accepted alternative", () => {
    const now = new Date("2026-12-06T12:00:00.000Z");
    const stored: StoredCard = { id: "ja:E:kissaten", lang: "ja", wordId: "kissaten", type: "E", lapses: 0, card: createEmptyCard(now) };
    const errorCard = buildDeck("ja", {}, true, 8, now, [stored]).find((card) => card.type === "E");
    expect(errorCard?.error).toEqual({
      wrong: "喫茶店で行きます。",
      right: "喫茶店へ行きます。",
      accept: ["喫茶店に行きます。"],
    });
  });

  it("includes generated custom words and their source sentence", () => {
    const custom = {
      id: "2cc0a4c4-80fb-4c2e-87c2-11e86843a2f5",
      sourceWordId: "手帳",
      lang: "ja" as const,
      s: "手帳",
      lemma: "手帳",
      reading: "てちょう",
      gloss: "planner",
      pos: { zh: "名词", en: "noun" },
      sourceSentence: "手帳を買いました。",
      addedAt: 1,
    };
    const deck = buildDeck(
      "ja",
      { "ja:手帳": "learning" },
      true,
      100,
      new Date("2026-12-06T12:00:00.000Z"),
      [],
      [custom],
    );
    const card = deck.find((item) => item.word.sourceWordId === custom.sourceWordId && item.type !== "E");
    expect(card?.word).toMatchObject({
      lemma: "手帳",
      reading: "てちょう",
      gloss: { zh: "planner", en: "planner" },
    });
    expect(card?.source?.s.tokens[0].s).toBe("手帳を買いました。");
  });

  it("deduplicates custom words only when their dictionary lemma and POS match", () => {
    const samePos = {
      id: "2cc0a4c4-80fb-4c2e-87c2-11e86843a201",
      sourceWordId: "mañana",
      lang: "es" as const,
      s: "mañana",
      lemma: "mañana",
      gloss: "tomorrow",
      pos: { zh: "副词", en: "adverb" },
      addedAt: 1,
    };
    const homograph = {
      id: "2cc0a4c4-80fb-4c2e-87c2-11e86843a202",
      sourceWordId: "cerca",
      lang: "es" as const,
      s: "cerca",
      lemma: "cerca (de)",
      gloss: "fence",
      pos: { zh: "名词", en: "noun" },
      addedAt: 2,
    };
    const deck = buildDeck(
      "es",
      { "es:manana": "learning", "es:cerca": "learning" },
      true,
      100,
      new Date("2026-12-06T12:00:00.000Z"),
      [],
      [samePos, homograph],
    );
    expect(deck.some((card) => card.word.id === samePos.id)).toBe(false);
    expect(deck.some((card) => card.word.id === homograph.id)).toBe(true);
  });

  it("deduplicates manual custom words by lemma when POS is missing", () => {
    const manual = {
      id: "2cc0a4c4-80fb-4c2e-87c2-11e86843a203",
      lang: "es" as const,
      s: "cerca",
      lemma: "cerca (de)",
      gloss: "nearby",
      addedAt: 3,
    };
    const newTwinDeck = buildDeck(
      "es",
      {},
      true,
      100,
      new Date("2026-12-06T12:00:00.000Z"),
      [],
      [manual],
    );
    const newTwinCards = newTwinDeck.filter((card) =>
      card.word.lemma === "cerca (de)" && card.type !== "E"
    );
    expect(newTwinCards.map((card) => card.word.id)).toEqual([manual.id]);

    const learningTwinDeck = buildDeck(
      "es",
      { "es:cerca": "learning" },
      true,
      100,
      new Date("2026-12-06T12:00:00.000Z"),
      [],
      [manual],
    );
    const learningTwinCards = learningTwinDeck.filter((card) =>
      card.word.lemma === "cerca (de)" && card.type !== "E"
    );
    expect(learningTwinCards.map((card) => card.word.id)).toEqual(["cerca"]);
  });

  it("does not require a target marker when the focus has none", () => {
    const focus = { ...buildGeneratedFocus("ja", 2, [], []), outputMarker: [] };
    expect(mockCorrect("ja", "今日はいい天気です。", focus)).toMatchObject({
      is_correct: true,
      corrected: "今日はいい天気です。",
      errors: [],
    });
  });
});

describe("review deck stored due state", () => {
  const now = new Date("2026-12-06T12:00:00.000Z");

  it("uses stored FSRS state and puts overdue cards before new cards", () => {
    const target = buildDeck("ja", { "ja:nomu": "learning", "ja:kissaten": "learning" }, true, 8, now).find((card) => card.type !== "E")!;
    const storedState = { ...createEmptyCard(now), due: new Date(now.getTime() - 1000), stability: 4 };
    const stored: StoredCard = {
      id: `${target.id}`,
      lang: "ja",
      wordId: target.word.id,
      type: target.type,
      lapses: 2,
      card: storedState,
    };
    const deck = buildDeck("ja", { "ja:nomu": "learning", "ja:kissaten": "learning" }, true, 8, now, [stored]);
    expect(deck[0].word.id).toBe(target.word.id);
    expect(deck[0].card.due).toEqual(storedState.due);
    expect(deck[0].lapses).toBe(2);
  });

  it("excludes stored cards that are not due yet", () => {
    const statuses: Record<string, WordStatus> = { "ja:nomu": "learning", "ja:kissaten": "learning" };
    const target = buildDeck("ja", statuses, true, 8, now).find((card) => card.type !== "E")!;
    const futureState = review(createEmptyCard(now), Rating.Good, now);
    const stored: StoredCard = {
      id: target.id,
      lang: "ja",
      wordId: target.word.id,
      type: target.type,
      lapses: 0,
      card: futureState,
    };
    const deck = buildDeck("ja", statuses, true, 8, now, [stored]);
    expect(deck.some((card) => card.word.id === target.word.id && card.type === target.type)).toBe(false);
  });

  it("shows a freshly learned card once a day: not again today, but again tomorrow", () => {
    // FSRS puts a card rated Good into short-term learning (due again after ~10 minutes).
    const statuses: Record<string, WordStatus> = { "ja:nomu": "learning" };
    const first = buildDeck("ja", statuses, true, 8, now).find((card) => card.type !== "E")!;
    const learning = review(createEmptyCard(now), Rating.Good, now);
    const scheduled: StoredCard = { id: first.id, lang: "ja", wordId: first.word.id, type: first.type, lapses: 0, card: learning };
    const anHourLater = new Date(now.getTime() + 60 * 60 * 1000);
    expect(buildDeck("ja", statuses, true, 8, anHourLater, [scheduled]).some((card) => card.word.id === first.word.id)).toBe(false);
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    expect(buildDeck("ja", statuses, true, 8, tomorrow, [scheduled]).some((card) => card.word.id === first.word.id)).toBe(true);
  });

  it("keeps a stored card type when an earlier word is added", () => {
    const words = Object.values(WORDS.ja);
    const targetIndex = words.findIndex((word, index) => word.id !== "kissaten" && index > 0);
    const targetWord = words[targetIndex]!;
    const earlierWord = words.slice(0, targetIndex).find((word) => word.id !== targetWord.id)!;
    const statuses: Record<string, "new" | "learning"> = Object.fromEntries(words.map((word) => [`ja:${word.id}`, "new" as const]));
    statuses[`ja:${targetWord.id}`] = "learning";
    const before = buildDeck("ja", statuses, false, 8, now).find((card) => card.word.id === targetWord.id && card.type !== "E")!;
    const stored: StoredCard = {
      id: before.id,
      lang: "ja",
      wordId: targetWord.id,
      type: before.type,
      lapses: 1,
      card: createEmptyCard(now),
    };

    const after = buildDeck("ja", {
      ...statuses,
      [`ja:${earlierWord.id}`]: "learning",
    }, false, 8, now, [stored]).find((card) => card.word.id === targetWord.id && card.type !== "E")!;
    expect(after.type).toBe(stored.type);
  });
});

describe("F7 romaji → kana (AC-F7.4)", () => {
  it.each([
    ["kyou", "きょう"],
    ["kitte", "きって"],
    ["shinbun", "しんぶん"],
    ["shimbun", "しんぶん"],
    ["toukyou", "とうきょう"],
    ["oneesan", "おねえさん"],
  ])("%s → %s", (r, k) => expect(toKana(r)).toBe(k));
});

describe("§5.6 leech mnemonic (AC-5.10)", () => {
  it("offers the mnemonic from the third lapse", () => {
    expect(shouldOfferMnemonic(2)).toBe(false);
    expect(shouldOfferMnemonic(3)).toBe(true);
  });
});

describe("§4.1 sizing and F7 trimming (AC-3.4)", () => {
  it("scales with the anchor", () => {
    expect(sessionSize(5).newWords).toBeLessThan(sessionSize(10).newWords);
    expect(sessionSize(15).newWords).toBeGreaterThan(sessionSize(10).newWords);
  });
  it("trims review sessions to the measured pace", () => {
    expect(reviewCardBudget(10, 8)).toBe(75);
    expect(reviewCardBudget(10, 12)).toBe(50);
  });
});

describe("§5.2 placement (AC-5.3 logic)", () => {
  it("stops after two consecutive wrong themes and starts at the first", () => {
    const r = [1, 2, 3, 4].map((theme) => ({ theme, ok: theme < 3 }));
    expect(placementStart(r)).toEqual({ start: 3, stop: true });
  });
  it("continues after a single miss", () => {
    expect(placementStart([{ theme: 1, ok: true }, { theme: 2, ok: false }, { theme: 3, ok: true }]).stop).toBe(false);
  });
});

describe("FSRS wrapper matches ts-fsrs reference (AC-F7.1)", () => {
  it("produces identical scheduling", () => {
    const ref = fsrs(generatorParameters({ request_retention: 0.9, enable_fuzz: false }));
    const now = new Date("2026-01-01T09:00:00Z");
    let a = createEmptyCard(now);
    let b = createEmptyCard(now);
    const seq = [Rating.Good, Rating.Good, Rating.Again, Rating.Hard, Rating.Easy];
    let t = now;
    for (const g of seq) {
      a = review(a, g, t);
      b = ref.next(b, t, g).card;
      expect(a.due.getTime()).toBe(b.due.getTime());
      expect(a.stability).toBeCloseTo(b.stability, 10);
      t = a.due;
    }
    expect(scheduler.parameters.request_retention).toBe(0.9);
  });
});

it("previews and rates a card from a faster clock without a negative FSRS interval", () => {
  const now = new Date("2026-12-01T01:00:00Z");
  const future = new Date("2026-12-26T01:00:00Z");
  const previous = review(createEmptyCard(future), Rating.Easy, future);
  expect(preview(previous, now)).toHaveLength(4);
  const updated = review(previous, Rating.Good, now);
  expect(updated.reps).toBe(previous.reps + 1);
  expect(updated.last_review).toEqual(now);
  expect(previous.last_review).toEqual(future);
});
