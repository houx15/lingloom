import { describe, expect, it } from "vitest";
import type { Sentence } from "@/lib/types";
import { activeTokenIndexes, sentenceText, spokenSentence, spokenWord, tokenCharRanges } from "@/components/readerText";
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

describe("speech uses the Japanese sentence reading independently of the display", () => {
  const tr = { zh: "", en: "" };
  it.each([
    ["今日", "きょう"], ["今日", "こんにち"], ["一日", "ついたち"], ["一日", "いちにち"],
    ["生物", "なまもの"], ["生物", "せいぶつ"], ["家", "いえ"], ["家", "うち"],
  ])("reads initial %s as annotated (%s)", (base, reading) => {
    const sentence: Sentence = { tokens: [{ s: base, ruby: [[base, reading]] }, { s: "です" }, { s: "。", p: true }], tr };
    const spoken = spokenSentence(sentence, "ja");
    expect(sentenceText(spoken, "ja")).toBe(reading + "です。");
    expect(sentenceText(sentence, "ja")).toBe(base + "です。");
    expect(activeTokenIndexes(spoken, "ja", [reading.length, reading.length + 1])).toEqual([1]);
  });

  it("preserves quotation marks, okurigana, particles, kana and unannotated names", () => {
    const sentence: Sentence = { tokens: [
      { s: "「", p: true }, { s: "行った", ruby: [["行", "い"], ["った"]] }, { s: "のは" },
      { s: "東京" }, { s: "タワー" }, { s: "。」", p: true },
    ], tr };
    const spoken = spokenSentence(sentence, "ja");
    expect(sentenceText(spoken, "ja")).toBe("「いったのは東京タワー。」");
    expect(activeTokenIndexes(spoken, "ja", [1, 4])).toEqual([1]);
  });

  it("uses each valid segment and falls back on empty, invalid or incomplete readings", () => {
    const sentence: Sentence = { tokens: [
      { s: "子供", ruby: [["子", "こ"], ["供", ""]] }, { s: "魚", ruby: [["魚", "sakana"]] },
      { s: "食べた", ruby: [["食", "た"]] }, { s: "朝", ruby: [] },
    ], tr };
    expect(sentenceText(spokenSentence(sentence, "ja"), "ja")).toBe("こ供魚食べた朝");
  });

  it("keeps sample display kanji even when speech expands the word length", () => {
    const sample = TEXTS.ja[0].sentences[0];
    const spoken = spokenSentence(sample, "ja");
    expect(sentenceText(spoken, "ja")).toBe("わたしはまいあさコーヒーをのみます。");
    expect(activeTokenIndexes(spoken, "ja", [4, 8])).toEqual([2]);
    expect(sentenceText(sample, "ja")).toBe("私は毎朝コーヒーを飲みます。");
  });

  it.each([
    ["コーヒー", "こーひー"], ["モモ", "もも"], ["アイス・ティー", "あいすてぃー"],
  ])("preserves %s on word buttons and in annotated sentences", (word, reading) => {
    expect(spokenWord(word, "ja", reading)).toBe(word);
    const sentence: Sentence = { tokens: [
      { s: word, ruby: [[word, reading]] }, { s: "を" }, { s: "買う", ruby: [["買", "か"], ["う"]] },
    ], tr };
    expect(sentenceText(spokenSentence(sentence, "ja"), "ja")).toBe(word + "をかう");
  });

  it("uses kana for dictionary words without substituting a conjugated reading for the lemma", () => {
    expect(spokenWord("喫茶店", "ja", "きっさてん")).toBe("きっさてん");
    expect(spokenWord("飲む", "ja", "のみ")).toBe("飲む");
    expect(spokenWord("喫茶店", "ja")).toBe("喫茶店");
    expect(spokenWord("café", "fr", "かふぇ")).toBe("café");
  });

  it.each(["es", "fr"] as const)("does not change %s spacing or elisions", (lang) => {
    const sentence = TEXTS[lang][0].sentences[0];
    expect(spokenSentence(sentence, lang)).toBe(sentence);
  });
});
