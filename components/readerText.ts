import type { LangCode, Sentence } from "@/lib/types";

export function sentenceText(s: Sentence, lang: LangCode) {
  return s.tokens.map((t, i) => (lang === "ja" || t.p || i === 0 || s.tokens[i - 1].join ? t.s : ` ${t.s}`)).join("");
}

export function tokenCharRanges(s: Sentence, lang: LangCode): [number, number][] {
  let cursor = 0;
  return s.tokens.map((tok, i) => {
    if (lang !== "ja" && !tok.p && i > 0 && !s.tokens[i - 1].join) {
      cursor++;
    }
    const start = cursor;
    cursor += tok.s.length;
    return [start, cursor];
  });
}

export function activeTokenIndexes(
  s: Sentence,
  lang: LangCode,
  range: [number, number] | null,
): number[] {
  if (!range) return [];
  const ranges = tokenCharRanges(s, lang);
  const overlapping = s.tokens.flatMap((tok, i) =>
    !tok.p && ranges[i]![0] < range[1] && range[0] < ranges[i]![1] ? [i] : []
  );
  if (overlapping.length > 0) return overlapping;
  let last = -1;
  s.tokens.forEach((tok, i) => {
    if (!tok.p && ranges[i]![0] <= range[0]) last = i;
  });
  return last < 0 ? [] : [last];
}

// A reading belongs to the displayed surface, not necessarily its dictionary
// lemma. Keep one output token per input token so kana offsets can highlight
// the corresponding kanji without changing the text shown or used for lookup.
const kana = /^[\p{Script=Hiragana}\p{Script=Katakana}ー゙゚]+$/u;
const katakana = /^[\p{Script=Katakana}ー・゙゚]+$/u;

export function spokenSentence(sentence: Sentence, lang: LangCode): Sentence {
  if (lang !== "ja") return sentence;
  return {
    ...sentence,
    tokens: sentence.tokens.map((token) => {
      const segments = token.ruby;
      if (!segments?.length || segments.map(([base]) => base).join("") !== token.s) return token;
      const s = segments.map(([base, reading]) =>
        reading && kana.test(reading) && !katakana.test(base) ? reading : base
      ).join("");
      return { ...token, s };
    }),
  };
}

export function spokenWord(text: string, lang: LangCode, reading?: string): string {
  if (lang !== "ja" || !/\p{Script=Han}/u.test(text) || !reading || !kana.test(reading)) return text;
  // Generated vocabulary can carry an inflected surface reading for a lemma.
  const ending = text.match(/[ぁ-ゖ]+$/u)?.[0];
  return ending && !reading.endsWith(ending) ? text : reading;
}
