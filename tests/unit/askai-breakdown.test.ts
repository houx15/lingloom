import { describe, expect, it } from "vitest";
import { answerFor } from "@/lib/askai";
import { ALL_TEXTS } from "@/lib/content";

describe("prototype grammar answers", () => {
  const qa = ALL_TEXTS.find((text) => text.lang === "ja")?.focus.qa;

  it("matches questions about で and へ", () => {
    const answer = answerFor(qa, "で和へ有什么区别");
    expect(answer?.q.zh).toContain("で");
    expect(answer?.q.zh).toContain("へ");
  });

  it("matches questions about the ます form", () => {
    expect(answerFor(qa, "how to make masu form")?.q.en).toContain("ます");
  });

  it("returns no match when no keys are present", () => {
    expect(answerFor(qa, "天气怎么样")).toBeNull();
  });

  it("matches every prepared question in both UI languages", () => {
    for (const text of ALL_TEXTS) {
      for (const item of text.focus.qa ?? []) {
        expect(answerFor(text.focus.qa, item.q.zh)).toBe(item);
        expect(answerFor(text.focus.qa, item.q.en)).toBe(item);
      }
    }
  });
});

describe("sentence breakdown data", () => {
  it("matches token surfaces and highlights an existing example substring", () => {
    for (const text of ALL_TEXTS) {
      for (const breakdown of text.focus.breakdowns ?? []) {
        const sentence = text.sentences[breakdown.sentenceIdx];
        const source = sentence.tokens.map((token) => token.s).join("").replace(/[、。]/g, "");
        const parts = breakdown.parts.map((part) => part.s).join("").replace(/[、。]/g, "");
        expect(parts).toBe(source);
        for (const example of breakdown.examples) expect(example.s).toContain(example.hi);
      }
    }
  });
});
