import { describe, expect, it } from "vitest";
import { activeTokenIndexes, sentenceText, tokenCharRanges } from "@/components/readerText";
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

  it("selects both tokens covered by a French contraction range", () => {
    const sentence = {
      tokens: [
        { s: "J’", join: true },
        { s: "aime" },
        { s: "le" },
        { s: "café" },
        { s: ".", p: true },
      ],
      tr: { zh: "", en: "" },
    };
    expect(sentenceText(sentence, "fr")).toBe("J’aime le café.");
    expect(activeTokenIndexes(sentence, "fr", [0, 6])).toEqual([0, 1]);
  });
});
