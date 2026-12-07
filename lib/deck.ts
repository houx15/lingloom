import { createEmptyCard, type Card } from "./core/fsrs";
import { TEXTS, WORDS } from "./content";
import type { LangCode, Sentence, Word, WordStatus } from "./types";

export type CardType = "R1" | "R2" | "R3" | "K" | "G" | "E";
export type DeckCard = { id: string; type: CardType; word: Word; lapses: number; source?: { s: Sentence; textId: string }; card: Card; error?: { wrong: string; right: string; accept?: string[] } };

export function sourceSentence(lang: LangCode, wordId: string) {
  for (const t of TEXTS[lang]) for (const s of t.sentences) if (s.tokens.some((tk) => tk.w === wordId)) return { s, textId: t.id };
  return undefined;
}

const HAS_KANJI = /[\u4e00-\u9faf]/;

/** Prototype deck: a mix of every card type the spec defines, trimmed to `limit`. */
export function buildDeck(lang: LangCode, statuses: Record<string, WordStatus>, silent: boolean, limit: number, now = new Date()): DeckCard[] {
  const words = Object.values(WORDS[lang]).filter((w) => (statuses[`${lang}:${w.id}`] ?? w.status) !== "new");
  const out: DeckCard[] = [];
  const mk = (type: CardType, w: Word, lapses = 0): DeckCard => {
    const c = createEmptyCard(now);
    return { id: `${lang}:${type}:${w.id}`, type, word: w, lapses, source: sourceSentence(lang, w.id), card: c };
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
  // interleave: put the leech first-ish, the error card third
  const sorted = [...out.filter((c) => c.lapses >= 3), ...out.filter((c) => c.lapses < 3)];
  sorted.splice(2, 0, e);
  return sorted.slice(0, limit);
}
