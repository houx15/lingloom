import { describe, expect, it } from "vitest";
import { buildDeck } from "../../lib/deck";
import { appendGeneratedText, useApp } from "../../lib/store";
import {
  buildGeneratedFocus,
  buildKnownLemmas,
  buildSeriesSummary,
  claimGenerationStart,
  generationFailureKind,
  generatedWordToCustomWord,
  rebuildGeneratedText,
  parseNdjsonStream,
  resetGenerationStart,
  resolveText,
  resolveTokenWord,
} from "../../lib/generate";
import { TEXTS, WORDS } from "../../lib/content";
import { THEMES } from "../../lib/content/themes";
import type { GenerateResult } from "../../lib/generate";
import type { GeneratedText, Sentence } from "../../lib/types";

function generatedText(id: string): GeneratedText {
  return {
    id,
    lang: "ja",
    themeNo: 6,
    topic: "咖啡",
    genre: "any",
    title: id,
    stage: 1,
    fallback: false,
    sentences: [{
      tokens: [{ s: "コーヒー", w: "ja:コーヒー" }],
      tr: { zh: "咖啡", en: "coffee" },
    }],
    words: {
      "ja:コーヒー": {
        id: "コーヒー",
        posClass: "noun",
        lemma: "コーヒー",
        pos: { zh: "名词", en: "noun" },
        gloss: { zh: "新生成释义", en: "generated gloss" },
        status: "new",
      },
    },
    exercises: [],
    report: { round: 0, checks: [], naturalness: 5, violations: [] },
  };
}

function streamFromChunks(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

describe("generation helpers", () => {
  const report = generatedText("report").report;
  const failureCases: Array<[string, GenerateResult, string | null]> = [
    ["unavailable", { error: "unavailable" }, "unavailable"],
    ["rate limited", { error: "rate_limited" }, "rate_limited"],
    ["network", { error: "network" }, "error"],
    ["incomplete stream", { error: "stream_incomplete" }, "error"],
    ["other error", { error: "server_error" }, "error"],
    ["failed result", { status: "failed", report }, "failed"],
    ["ok result without text", { status: "ok", report }, "failed"],
    ["fallback result without text", { status: "fallback", report }, "failed"],
    ["ok result with text", { status: "ok", text: generatedText("ok"), report }, null],
    ["fallback result with text", { status: "fallback", text: generatedText("fallback"), report }, null],
    ["rejected result", { status: "rejected", report }, null],
  ];
  it.each(failureCases)(
    "classifies %s",
    (_name, result, expected) => {
      expect(generationFailureKind(result)).toBe(expected);
    },
  );

  it("allows generation to restart after the start guard is reset", () => {
    const guard = { current: null as string | null };
    expect(claimGenerationStart(guard, "session")).toBe(true);
    expect(claimGenerationStart(guard, "session")).toBe(false);
    resetGenerationStart(guard, "session");
    expect(claimGenerationStart(guard, "session")).toBe(true);
  });

  it("parses NDJSON progress and results split across chunks and partial lines", async () => {
    const progress: unknown[] = [];
    const messages = [
      '{"type":"progress","step":"safety","state":"start"}\n',
      '{"type":"progress","step":"write","state":"done"}\n{"type":"result","status":"ok","text":',
      '{"id":"generated"},"report":{"round":0,"checks":[],"naturalness":5,"violations":[]}}\n',
    ];
    const result = await parseNdjsonStream(streamFromChunks(messages), (event) => progress.push(event));
    expect(progress).toHaveLength(2);
    expect(result).toMatchObject({
      status: "ok",
      text: { id: "generated" },
      report: { round: 0 },
    });
  });

  it("returns stream_incomplete when an NDJSON stream has no final record", async () => {
    await expect(parseNdjsonStream(streamFromChunks([
      '{"type":"progress","step":"write","state":"start"}\n',
    ]))).resolves.toEqual({ error: "stream_incomplete" });
  });

  it("keeps only the newest 30 generated texts in the persisted store map", () => {
    let texts: Record<string, GeneratedText> = {};
    for (let index = 0; index < 35; index += 1) {
      const text = generatedText(`text-${index}`);
      texts = appendGeneratedText(texts, text);
    }
    expect(Object.keys(texts)).toHaveLength(30);
    expect(Object.values(texts)[0].id).toBe("text-34");
    expect(texts["text-4"]).toBeUndefined();
    expect(texts["text-5"]).toBeDefined();
  });

  it("resolves sample and generated texts by id", () => {
    const sample = TEXTS.ja[0];
    expect(resolveText(sample.id, {})).toBe(sample);
    const generated = generatedText("generated-1");
    const resolved = resolveText(generated.id, { [generated.id]: generated });
    expect(resolved).toMatchObject({ id: generated.id, focus: { themeNo: 6, exampleIdx: 0 } });
    expect(resolved?.focus).not.toHaveProperty("breakdowns");
    expect(resolved?.focus).not.toHaveProperty("qa");
  });

  it("rebuilds a saved generated text from its content and sentence rows", () => {
    const row = {
      id: "saved",
      language: "ja" as const,
      theme_no: 6,
      topic: "coffee",
      genre: "any" as const,
      stage: 2,
      fallback_flag: false,
      check_report: { round: 1, checks: [], naturalness: 5, violations: [] },
      content: {
        title: "コーヒー",
        words: generatedText("words").words,
        exercises: [],
        stage: 2,
      },
    };
    const rebuilt = rebuildGeneratedText(row, [{
      idx: 0,
      tokens: [{ s: "コーヒー", w: "ja:コーヒー" }],
      translation: { zh: "咖啡", en: "coffee" },
    }]);
    expect(rebuilt).toMatchObject({
      id: "saved",
      title: "コーヒー",
      stage: 2,
      sentences: [{ tokens: [{ s: "コーヒー" }], tr: { zh: "咖啡", en: "coffee" } }],
    });
  });

  it("builds a capped series summary from the prior text and falls back to its topic", () => {
    const generated = generatedText("series-source");
    expect(buildSeriesSummary({
      textId: generated.id,
      topic: "fallback topic",
      series: 2,
    }, { [generated.id]: generated })).toBe("Part 2: コーヒー");
    expect(buildSeriesSummary({
      textId: "missing",
      topic: "fallback topic",
      series: 2,
    }, {})).toBe("Part 2: fallback topic");
    const longText = {
      ...generated,
      sentences: [{ tokens: [{ s: "x".repeat(600) }], tr: { zh: "", en: "" } }],
    };
    expect(buildSeriesSummary({
      textId: generated.id,
      topic: "",
      series: 1,
    }, { [generated.id]: longText })).toHaveLength(500);
  });

  it("builds generated focus by reusing stable sample fields and omitting indexed fields", () => {
    const sample = TEXTS.ja.find((text) => text.focus.themeNo === 6)!;
    const sentences: Sentence[] = generatedText("focus").sentences;
    const focus = buildGeneratedFocus("ja", 6, sentences, []);
    expect(focus.title).toEqual(sample.focus.title);
    expect(focus.explanation).toEqual(sample.focus.explanation);
    expect(focus.mnemonic).toEqual(sample.focus.mnemonic);
    expect(focus.tags).toEqual(sample.focus.tags);
    expect(focus.outputTask).toEqual(sample.focus.outputTask);
    expect(focus.outputMarker).toEqual(sample.focus.outputMarker);
    expect(focus.outputSample).toEqual(sample.focus.outputSample);
    expect(focus.exampleIdx).toBe(0);
    expect(focus.exercises).toEqual([]);
    expect(focus).not.toHaveProperty("breakdowns");
    expect(focus).not.toHaveProperty("qa");

    const themeWithoutSample = THEMES.ja.find((theme) =>
      !TEXTS.ja.some((text) => text.focus.themeNo === theme.no)
    )!;
    const generic = buildGeneratedFocus("ja", themeWithoutSample.no, sentences, []);
    expect(generic.title).toEqual(themeWithoutSample.title);
    expect(generic.explanation.zh).toContain(themeWithoutSample.points);
    expect(generic.explanation.en).toContain(themeWithoutSample.goal.en);
    expect(generic.outputMarker).toEqual([]);
    expect(generic.outputSample).toBe("");
  });

  it("builds deduplicated known lemmas from learned words and saved words, capped at 800", () => {
    const [learning, mastered, newWord] = Object.values(WORDS.ja);
    const known = buildKnownLemmas(
      "ja",
      {
        [`ja:${learning.id}`]: "learning",
        [`ja:${mastered.id}`]: "mastered",
        [`ja:${newWord.id}`]: "new",
      },
      [
        { id: "saved-1", lang: "ja", s: learning.lemma, addedAt: 1 },
        { id: "saved-2", lang: "ja", s: "手帳", addedAt: 2 },
        { id: "saved-3", lang: "fr", s: "café", addedAt: 3 },
      ],
    );
    expect(known).toContain(learning.lemma.toLowerCase());
    expect(known).toContain(mastered.lemma.toLowerCase());
    expect(known).toContain("手帳");
    expect(known).not.toContain(newWord.lemma.toLowerCase());
    expect(known).not.toContain("café");
    expect(new Set(known).size).toBe(known.length);

    const manySaved = Array.from({ length: 900 }, (_, index) => ({
      id: `saved-${index}`,
      lang: "ja" as const,
      s: `custom-${index}`,
      addedAt: index,
    }));
    expect(buildKnownLemmas("ja", {}, manySaved)).toHaveLength(800);
  });

  it("drops known lemmas longer than the generation request limit", () => {
    const longPhrase = "x".repeat(50);
    expect(
      buildKnownLemmas("ja", {}, [
        { id: "long", lang: "ja", s: longPhrase, addedAt: 1 },
      ]),
    ).not.toContain(longPhrase);
  });

  it("stores generated vocabulary with metadata and avoids dictionary or duplicate custom words", () => {
    const generated = {
      id: "手帳",
      lemma: "手帳",
      reading: "てちょう",
      pos: { zh: "名词", en: "noun" },
      gloss: { zh: "手账", en: "planner" },
      status: "new" as const,
    };
    const custom = generatedWordToCustomWord(
      generated,
      "ja",
      "en",
      "手帳を買いました。",
      [],
    );
    expect(custom).toEqual({
      id: "手帳",
      sourceWordId: "手帳",
      origin: "generated",
      lang: "ja",
      s: "手帳",
      lemma: "手帳",
      reading: "てちょう",
      gloss: "planner",
      pos: generated.pos,
      sourceSentence: "手帳を買いました。",
    });
    expect(
      generatedWordToCustomWord(
        generated,
        "ja",
        "en",
        "手帳を買いました。",
        [{ ...custom!, id: "different-id", addedAt: 1 }],
      ),
    ).toBeUndefined();
    expect(
      generatedWordToCustomWord(
        {
          ...generated,
          id: "私",
          lemma: "私",
          posClass: "other",
          pos: { zh: "代词", en: "pronoun" },
        },
        "ja",
        "en",
        "私は学生です。",
        [],
      ),
    ).toBeUndefined();

    useApp.getState().reset();
    useApp.getState().upsertGeneratedWord(custom!);
    useApp.getState().upsertGeneratedWord({ ...custom!, id: "different-id" });
    expect(useApp.getState().customWords).toHaveLength(1);
    expect(useApp.getState().customWords[0].id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(
      buildKnownLemmas("ja", { "ja:手帳": "learning" }, useApp.getState().customWords),
    ).toContain("手帳");
    useApp.getState().reset();
  });

  it("keeps the same generated lemma separately for each language", () => {
    useApp.getState().reset();
    const lemma = "generated-word";
    useApp.getState().upsertGeneratedWord({
      id: lemma,
      lang: "ja",
      s: lemma,
      lemma,
      sourceWordId: lemma,
    });
    useApp.getState().upsertGeneratedWord({
      id: lemma,
      lang: "es",
      s: lemma,
      lemma,
      sourceWordId: lemma,
    });
    const customWords = useApp.getState().customWords;
    expect(customWords).toHaveLength(2);
    expect(customWords.map((word) => word.lang).sort()).toEqual(["es", "ja"]);
    expect(new Set(customWords.map((word) => word.id)).size).toBe(2);
    useApp.getState().reset();
  });

  it("collects generated-only words by source id and removes them when uncollected", () => {
    useApp.getState().reset();
    const generated = {
      id: "手帳",
      lemma: "手帳",
      pos: { zh: "名词", en: "noun" },
      gloss: { zh: "手账", en: "planner" },
      status: "new" as const,
    };
    const custom = generatedWordToCustomWord(
      generated,
      "ja",
      "en",
      "手帳を買いました。",
      [],
    )!;
    useApp.getState().setWordStatus("ja", custom.sourceWordId!, "learning");
    useApp.getState().upsertGeneratedWord(custom);

    const collected = useApp.getState();
    expect(collected.customWords[0]).toMatchObject({
      sourceWordId: "手帳",
      origin: "generated",
    });
    expect(collected.customWords[0].id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(
      buildDeck("ja", collected.wordStatus, true, 1000, new Date(), [], collected.customWords)
        .some((card) => card.word.sourceWordId === "手帳"),
    ).toBe(true);
    expect(buildKnownLemmas("ja", collected.wordStatus, collected.customWords)).toContain("手帳");

    useApp.getState().setWordStatus("ja", "手帳", "new");
    const uncollected = useApp.getState();
    expect(uncollected.customWords).toHaveLength(0);
    expect(uncollected.wordStatus["ja:手帳"]).toBeUndefined();
    expect(
      buildDeck("ja", uncollected.wordStatus, true, 1000, new Date(), [], uncollected.customWords)
        .some((card) => card.word.lemma === "手帳"),
    ).toBe(false);
    expect(buildKnownLemmas("ja", uncollected.wordStatus, uncollected.customWords)).not.toContain("手帳");
    useApp.getState().reset();
  });

  it("links a generated lemma to an existing manual word without replacing or deleting it", () => {
    useApp.getState().reset();
    useApp.getState().addCustomWord({
      lang: "ja",
      s: "手帳",
      lemma: "手帳",
      gloss: "My personal gloss",
    });
    const manualId = useApp.getState().customWords[0].id;
    useApp.getState().upsertGeneratedWord({
      id: "手帳",
      sourceWordId: "手帳",
      origin: "generated",
      lang: "ja",
      s: "手帳",
      lemma: "手帳",
      gloss: "Generated gloss",
    });
    const linked = useApp.getState().customWords[0];
    expect(useApp.getState().customWords).toHaveLength(1);
    expect(linked).toMatchObject({
      id: manualId,
      sourceWordId: "手帳",
      gloss: "My personal gloss",
    });
    expect(linked.origin).toBeUndefined();

    useApp.getState().setWordStatus("ja", "手帳", "learning");
    useApp.getState().setWordStatus("ja", "手帳", "new");
    expect(useApp.getState().customWords).toHaveLength(1);
    expect(useApp.getState().customWords[0].id).toBe(manualId);
    expect(useApp.getState().wordStatus["ja:手帳"]).toBe("new");
    useApp.getState().reset();
  });

  it("uses dictionary ids for generated words already in the dictionary", () => {
    const token = { s: "コーヒー", w: "ja:コーヒー" };
    const generated = generatedText("word").words["ja:コーヒー"];
    const dictionaryWord = Object.values(WORDS.ja).find((word) =>
      word.lemma.normalize("NFC").toLowerCase() === "コーヒー"
    )!;
    const word = resolveTokenWord(token, "ja", { "ja:コーヒー": generated });
    expect(word?.id).toBe(dictionaryWord.id);
    expect(
      generatedWordToCustomWord(
        generated,
        "ja",
        "en",
        "コーヒーを飲みました。",
        [],
      ),
    ).toBeUndefined();
    useApp.getState().reset();
    useApp.getState().setWordStatus("ja", word!.id, "learning");
    const statuses = useApp.getState().wordStatus;
    expect(statuses[`ja:${dictionaryWord.id}`]).toBe("learning");
    expect(useApp.getState().customWords).toHaveLength(0);
    const deck = buildDeck(
      "ja",
      statuses,
      true,
      1000,
    );
    expect(
      deck.some((card) => card.type !== "E" && card.word.id === dictionaryWord.id),
    ).toBe(true);
    useApp.getState().reset();
  });

  it("aligns generated words to dictionary entries only when their POS classes match", () => {
    const nounToken = { s: "cerca", w: "es:cerca", posClass: "noun" as const };
    const generatedNoun = {
      id: "cerca",
      lemma: "cerca (de)",
      posClass: "noun" as const,
      pos: { zh: "名词", en: "noun" },
      gloss: { zh: "篱笆", en: "fence" },
      status: "new" as const,
    };
    const mismatch = resolveTokenWord(
      nounToken,
      "es",
      { "es:cerca": generatedNoun },
    );
    expect(mismatch).toBe(generatedNoun);
    expect(generatedWordToCustomWord(generatedNoun, "es", "en", "La cerca es alta.", [])).toMatchObject({
      sourceWordId: "cerca",
      origin: "generated",
    });

    const generatedAdverb = {
      ...generatedNoun,
      posClass: "adverb" as const,
      pos: { zh: "副词", en: "adverb" },
    };
    const aligned = resolveTokenWord(
      { ...nounToken, posClass: "adverb" },
      "es",
      { "es:cerca": generatedAdverb },
    );
    expect(aligned?.id).toBe("cerca");
    expect(aligned?.posClass).toBe("adverb");
    expect(generatedWordToCustomWord(generatedAdverb, "es", "en", "Vive cerca.", [])).toBeUndefined();
  });

  it("aligns mañana as an adverb to its dictionary entry covering tomorrow", () => {
    const generated = {
      id: "mañana",
      lemma: "mañana",
      posClass: "adverb" as const,
      pos: { zh: "副词", en: "adverb" },
      gloss: { zh: "", en: "" },
      status: "new" as const,
    };
    const aligned = resolveTokenWord(
      { s: "mañana", w: "es:mañana", posClass: "adverb" },
      "es",
      { "es:mañana": generated },
    );
    expect(aligned?.id).toBe("manana");
    expect(aligned?.gloss.en).toContain("tomorrow");
  });

  it("uses a generated storm-text gloss for a dictionary-aligned French word", () => {
    const stormText: GeneratedText = {
      ...generatedText("storm"),
      lang: "fr",
      topic: "storm",
      sentences: [{
        tokens: [{ s: "éclair", w: "fr:éclair", posClass: "noun" }],
        tr: { zh: "暴风雨中的闪电。", en: "A flash of lightning in the storm." },
      }],
      words: {
        "fr:éclair": {
          id: "éclair",
          lemma: "éclair",
          posClass: "noun",
          pos: { zh: "名词", en: "noun" },
          gloss: { zh: "风暴中的闪电", en: "lightning flash in a storm" },
          status: "new",
        },
      },
    };
    const aligned = resolveTokenWord(
      stormText.sentences[0].tokens[0],
      "fr",
      stormText.words,
    );
    expect(aligned?.id).toBe("eclair");
    expect(aligned?.gloss).toEqual({ zh: "风暴中的闪电", en: "lightning flash in a storm" });
  });

  it("looks up static dictionary words by analyzer lemma", () => {
    const expected = Object.values(WORDS.ja).find((word) => word.pos.en === "noun")!;
    const token = { s: expected.lemma, w: `ja:${expected.lemma}`, posClass: "noun" as const };
    expect(resolveTokenWord(token, "ja")?.id).toBe(expected.id);
  });
});
