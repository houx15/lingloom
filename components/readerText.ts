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
