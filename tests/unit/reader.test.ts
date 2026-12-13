import { describe, expect, it } from "vitest";
import { sentenceText, tokenCharRanges } from "@/components/readerText";
import { TEXTS } from "@/lib/content";

describe("Reader token character ranges", () => {
  it.each(["ja", "es", "fr"] as const)(
    "matches sentence text slices for %s samples",
    (lang) => {
      for (const text of TEXTS[lang].slice(0, 3)) {
        for (const sentence of text.sentences) {
          const ranges = tokenCharRanges(sentence, lang);
          expect(ranges).toHaveLength(sentence.tokens.length);
          sentence.tokens.forEach((tok, i) => {
            const [start, end] = ranges[i]!;
            expect(sentenceText(sentence, lang).slice(start, end)).toBe(tok.s);
          });
        }
      }
    },
  );
});
