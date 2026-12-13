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
