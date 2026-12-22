import { createEmptyCard, State, type Card } from "./core/fsrs";
import { TEXTS, WORDS } from "./content";
import { posLabelsOverlap } from "./content/pos";
import type { LangCode, Sentence, Word, WordStatus } from "./types";
import type { CustomWord, StoredCard } from "./store";

export type CardType = "R1" | "R2" | "R3" | "K" | "G" | "E";
export type DeckCard = { id: string; type: CardType; word: Word; lapses: number; source?: { s: Sentence; textId: string }; card: Card; rev?: number; dev?: string; error?: { wrong: string; right: string; accept?: string[] } };

export function sourceSentence(lang: LangCode, wordId: string, customWords: CustomWord[] = []) {
  for (const t of TEXTS[lang]) for (const s of t.sentences) if (s.tokens.some((tk) => tk.w === wordId)) return { s, textId: t.id };
  const lemma = wordId.startsWith(`${lang}:`) ? wordId.slice(lang.length + 1) : wordId;
  const custom = customWords.find((word) =>
    word.lang === lang &&
    (word.id === wordId ||
      (word.lemma ?? word.s).normalize("NFC").toLowerCase() === lemma.normalize("NFC").toLowerCase())
  );
  if (custom?.sourceSentence) {
    return {
      s: { tokens: [{ s: custom.sourceSentence }], tr: { zh: "", en: "" } },
      textId: `custom:${custom.id}`,
    };
  }
  return undefined;
}

const HAS_KANJI = /[\u4e00-\u9faf]/;

/** Review deck: every card type the spec defines for the learner's own words, trimmed to `limit`. */
function reviveCard(card: Card): Card {
  const value = card as Card & { due: Date | string; last_review?: Date | string };
  return {
    ...card,
    due: new Date(value.due),
    last_review: value.last_review ? new Date(value.last_review) : undefined,
  };
}

export function buildDeck(lang: LangCode, statuses: Record<string, WordStatus>, silent: boolean, limit: number, now = new Date(), storedCards: StoredCard[] = [], customWords: CustomWord[] = []): DeckCard[] {
  const dictionaryWords = Object.values(WORDS[lang]);
  const statusKey = (word: Pick<Word, "id" | "sourceWordId">) => `${lang}:${word.sourceWordId ?? word.id}`;
  /**
   * The statuses shipped with the sample dictionary are demo defaults, not a study history.
   * A dictionary word is only reviewed once the learner has met it: they set its status,
   * or it already has a scheduled card (so earlier reviews are never dropped).
   */
  const dictionaryIsInDeck = (word: Word) => {
    const explicit = statuses[statusKey(word)];
    return explicit !== undefined
      ? explicit !== "new"
      : storedCards.some((item) => item.lang === lang && item.wordId === word.id && item.type !== "E");
  };
  const customIsInDeck = (word: Word) => (statuses[statusKey(word)] ?? word.status) !== "new";
  const custom: Word[] = customWords
    .filter((word) => word.lang === lang && word.gloss?.trim())
    .filter((word) => !dictionaryWords.some((dictionaryWord) => {
      const sameLemma =
        (dictionaryWord.lemma ?? dictionaryWord.id).normalize("NFC").toLowerCase() ===
          (word.lemma ?? word.s).normalize("NFC").toLowerCase();
      return sameLemma && dictionaryIsInDeck(dictionaryWord) &&
        (!word.pos || posLabelsOverlap(dictionaryWord.pos, word.pos));
    }))
    .map((word) => {
      const statusId = word.sourceWordId ?? word.id;
      const status: WordStatus = statuses[`${lang}:${statusId}`] ??
        (word.sourceWordId ? "new" : "learning");
      return {
        id: word.id,
        ...(word.sourceWordId ? { sourceWordId: word.sourceWordId } : {}),
        lemma: word.lemma ?? word.s,
        ...(word.reading ? { reading: word.reading } : {}),
        pos: word.pos ?? { zh: "自定义", en: "Custom" },
        gloss: { zh: word.gloss!, en: word.gloss! },
        status,
      };
    });
  const words = [
    ...dictionaryWords.filter(dictionaryIsInDeck),
    ...custom.filter(customIsInDeck),
  ];
  const out: DeckCard[] = [];
  const mk = (type: CardType, w: Word, lapses = 0): DeckCard => {
    const stored = storedCards.find((item) => item.lang === lang
      && item.wordId === w.id
      && (type === "E" ? item.type === "E" : item.type !== "E"));
    const cardType = stored?.type ?? type;
    return {
      id: `${lang}:${cardType}:${w.id}`,
      type: cardType,
      word: w,
      lapses: stored?.lapses ?? lapses,
      ...(stored?.rev !== undefined ? { rev: stored.rev } : {}),
      ...(stored?.dev ? { dev: stored.dev } : {}),
      source: sourceSentence(lang, w.id, customWords),
      card: stored ? reviveCard(stored.card) : createEmptyCard(now),
    };
  };
  words.forEach((w, i) => {
    if (lang === "ja" && HAS_KANJI.test(w.lemma) && w.reading && i % 3 === 0) out.push(mk("K", w));
    else if (lang !== "ja" && w.gender && i % 3 === 0) out.push(mk("G", w));
    else if (!silent && i % 4 === 1) out.push(mk("R2", w));
    else if (i % 5 === 2) out.push(mk("R3", w));
    else out.push(mk("R1", w, i === 0 ? 3 : 0));
  });
  const err: { wrong: string; right: string; w: string; accept?: string[] } = { ja: { wrong: "喫茶店で行きます。", right: "喫茶店へ行きます。", w: "kissaten", accept: ["喫茶店に行きます。"] }, es: { wrong: "Me gusta los pasteles.", right: "Me gustan los pasteles.", w: "pastel" }, fr: { wrong: "J'aime du café.", right: "J'aime le café.", w: "cafe" } }[lang];
  const candidates = [...out];
  // Error (E) cards have no generator yet. The prototype sample is only served to learners
  // who already scheduled it, so nobody is quizzed on a sentence they never wrote.
  if (storedCards.some((item) => item.lang === lang && item.type === "E" && item.wordId === err.w)) {
    const e = { ...mk("E", WORDS[lang][err.w]), id: `${lang}:E:1`, error: { wrong: err.wrong, right: err.right, ...(err.accept ? { accept: err.accept } : {}) } };
    candidates.splice(Math.min(2, candidates.length), 0, e);
  }
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  // FSRS puts a freshly rated card into short-term learning (due again after ~10 minutes). The daily
  // session shows every card once a day, so a learning card already seen today waits until tomorrow.
  const seenTodayInLearning = (card: Card) =>
    (card.state === State.Learning || card.state === State.Relearning) &&
    card.last_review !== undefined && card.last_review.getTime() >= dayStart.getTime();
  const deck = candidates.filter((card) => {
    const stored = storedCards.some((item) => item.lang === lang && item.type === card.type && item.wordId === card.word.id);
    return !stored || (card.card.due.getTime() <= now.getTime() && !seenTodayInLearning(card.card));
  });
  deck.sort((a, b) => a.card.due.getTime() - b.card.due.getTime());
  return deck.slice(0, limit);
}
