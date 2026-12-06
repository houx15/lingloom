import { createEmptyCard, type Card } from "./core/fsrs";
import { TEXTS, WORDS } from "./content";
import type { LangCode, Sentence, Word, WordStatus } from "./types";
import type { StoredCard } from "./store";

export type CardType = "R1" | "R2" | "R3" | "K" | "G" | "E";
export type DeckCard = { id: string; type: CardType; word: Word; lapses: number; source?: { s: Sentence; textId: string }; card: Card; error?: { wrong: string; right: string; accept?: string[] } };

export function sourceSentence(lang: LangCode, wordId: string) {
  for (const t of TEXTS[lang]) for (const s of t.sentences) if (s.tokens.some((tk) => tk.w === wordId)) return { s, textId: t.id };
  return undefined;
}

const HAS_KANJI = /[\u4e00-\u9faf]/;

/** Prototype deck: a mix of every card type the spec defines, trimmed to `limit`. */
function reviveCard(card: Card): Card {
  const value = card as Card & { due: Date | string; last_review?: Date | string };
  return {
    ...card,
    due: new Date(value.due),
    last_review: value.last_review ? new Date(value.last_review) : undefined,
  };
}

export function buildDeck(lang: LangCode, statuses: Record<string, WordStatus>, silent: boolean, limit: number, now = new Date(), storedCards: StoredCard[] = []): DeckCard[] {
  const words = Object.values(WORDS[lang]).filter((w) => (statuses[`${lang}:${w.id}`] ?? w.status) !== "new");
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
      source: sourceSentence(lang, w.id),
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
  const ew = WORDS[lang][err.w];
  const e = { ...mk("E", ew), id: `${lang}:E:1`, error: { wrong: err.wrong, right: err.right, ...(err.accept ? { accept: err.accept } : {}) } };
  const candidates = [...out];
  candidates.splice(Math.min(2, candidates.length), 0, e);
  const deck = candidates.filter((card) => {
    const stored = storedCards.some((item) => item.lang === lang && item.type === card.type && item.wordId === card.word.id);
    return !stored || card.card.due.getTime() <= now.getTime();
  });
  deck.sort((a, b) => a.card.due.getTime() - b.card.due.getTime());
  return deck.slice(0, limit);
}
