import { findText, TEXTS, WORDS } from "./content";
import { dictionaryPosMatches, posLabelClasses } from "./content/pos";
import { THEMES } from "./content/themes";
import { supabase } from "./supabase";
import { useApp, type CustomWord, type GenerationFailureKind, type LibraryEntry } from "./store";
import type {
  CheckReport,
  Exercise,
  GeneratedText,
  GrammarFocus,
  LangCode,
  L10n,
  Sentence,
  SessionText,
  Token,
  UiLang,
  Word,
  WordPosClass,
} from "./types";

export type GenerateProgress = {
  step: "safety" | "write" | "annotate" | "check" | "repair" | "exercises" | "save";
  state: "start" | "done";
  round?: number;
};

export type GenerateResult =
  | { status: "ok" | "fallback" | "rejected" | "failed"; text?: GeneratedText; report: CheckReport }
  | { error: string };

export function generationFailureKind(
  result: GenerateResult,
): GenerationFailureKind | null {
  if ("error" in result) {
    if (result.error === "unavailable" || result.error === "rate_limited") {
      return result.error;
    }
    return "error";
  }
  if (result.status === "failed") return "failed";
  if (result.status === "rejected") return null;
  return result.text ? null : "failed";
}

export type GenerateRequest = {
  lang: LangCode;
  uiLang: UiLang;
  themeNo: number;
  topic: string;
  genre: GeneratedText["genre"];
  knownLemmas: string[];
  seriesSummary?: string;
};

const KNOWN_LEMMA_PATTERN = /^[\p{L}\p{M}\p{N}'’ -]{1,40}$/u;

function isKnownLemma(value: string) {
  return KNOWN_LEMMA_PATTERN.test(value) &&
    value.trim().length > 0 &&
    value.split(" ").filter(Boolean).length <= 3;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isProgress(value: unknown): value is GenerateProgress {
  return isRecord(value) &&
    ["safety", "write", "annotate", "check", "repair", "exercises", "save"].includes(String(value.step)) &&
    (value.state === "start" || value.state === "done") &&
    (value.round === undefined || typeof value.round === "number");
}

export async function parseNdjsonStream(
  stream: ReadableStream<Uint8Array>,
  onProgress: (event: GenerateProgress) => void = () => {},
): Promise<GenerateResult> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let result: GenerateResult | undefined;
  const consume = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let value: unknown;
    try {
      value = JSON.parse(trimmed);
    } catch {
      return;
    }
    if (!isRecord(value)) return;
    if (value.type === "progress" && isProgress(value)) {
      onProgress(value);
    } else if (value.type === "error" && typeof value.code === "string") {
      result = { error: value.code };
    } else if (
      value.type === "result" &&
      ["ok", "fallback", "rejected", "failed"].includes(String(value.status)) &&
      isRecord(value.report)
    ) {
      result = {
        status: value.status as "ok" | "fallback" | "rejected" | "failed",
        ...(isRecord(value.text) ? { text: value.text as unknown as GeneratedText } : {}),
        report: value.report as unknown as CheckReport,
      };
    }
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? "";
      for (const line of lines) consume(line);
    }
    pending += decoder.decode();
    consume(pending);
    return result ?? { error: "stream_incomplete" };
  } finally {
    reader.releaseLock();
  }
}

export async function generateText(
  request: GenerateRequest,
  onProgress: (event: GenerateProgress) => void = () => {},
  signal?: AbortSignal,
): Promise<GenerateResult> {
  const endpoint = process.env.NEXT_PUBLIC_GENERATE_URL ??
    (process.env.NEXT_PUBLIC_SUPABASE_URL
      ? `${process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, "")}/functions/v1/generate`
      : null);
  if (!endpoint || !supabase) return { error: "unavailable" };
  try {
    const { data, error } = await supabase.auth.getSession();
    const accessToken = data.session?.access_token;
    if (error || !accessToken) return { error: "unavailable" };
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
        "content-type": "application/json",
      },
      body: JSON.stringify(request),
      ...(signal ? { signal } : {}),
    });
    if (response.status === 503 || response.status === 401) {
      return { error: "unavailable" };
    }
    if (response.status >= 500) return { error: "network" };
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      return {
        error: isRecord(body) && typeof body.error === "string"
          ? body.error
          : "network",
      };
    }
    if (!response.body) return { error: "network" };
    return await parseNdjsonStream(response.body, onProgress);
  } catch (error) {
    if (
      signal?.aborted ||
      (error instanceof Error && error.name === "AbortError")
    ) return { error: "unavailable" };
    return { error: "network" };
  }
}

export function buildKnownLemmas(
  lang: LangCode,
  wordStatus: Record<string, string>,
  customWords: CustomWord[],
): string[] {
  const lemmas = new Set<string>();
  const addLemma = (lemma: string) => {
    if (isKnownLemma(lemma)) lemmas.add(normalizeLemma(lemma));
  };
  for (const word of Object.values(WORDS[lang])) {
    const status = wordStatus[`${lang}:${word.id}`] ?? word.status;
    if (status === "learning" || status === "mastered") {
      addLemma(word.lemma);
    }
  }
  for (const word of customWords) {
    if (word.lang !== lang) continue;
    if (word.sourceWordId) {
      const status = wordStatus[`${lang}:${word.sourceWordId}`];
      if (status !== "learning" && status !== "mastered") continue;
    }
    addLemma(word.lemma ?? word.s);
  }
  return [...lemmas].slice(0, 800);
}

export function claimGenerationStart(
  guard: { current: string | null },
  generationKey: string,
): boolean {
  if (guard.current === generationKey) return false;
  guard.current = generationKey;
  return true;
}

export function resetGenerationStart(
  guard: { current: string | null },
  generationKey: string,
) {
  if (guard.current === generationKey) guard.current = null;
}

export function generatedWordToCustomWord(
  word: Word,
  lang: LangCode,
  uiLang: UiLang,
  sourceSentence: string,
  customWords: CustomWord[],
): Omit<CustomWord, "addedAt"> | undefined {
  const lemma = normalizeLemma(word.lemma);
  const staticWord = dictionaryMatch(lang, word);
  const existing = customWords.find((candidate) =>
    candidate.lang === lang &&
    normalizeLemma(candidate.lemma ?? candidate.s) === lemma
  );
  if (staticWord || existing?.sourceWordId) return undefined;
  const sourceWordId = word.sourceWordId ?? word.id;
  return {
    id: sourceWordId,
    sourceWordId,
    origin: "generated",
    lang,
    s: word.lemma,
    lemma: word.lemma,
    ...(word.reading ? { reading: word.reading } : {}),
    gloss: word.gloss[uiLang],
    pos: word.pos,
    sourceSentence,
  };
}

export function buildGeneratedFocus(
  lang: LangCode,
  themeNo: number,
  sentences: Sentence[],
  exercises: GeneratedText["exercises"],
): GrammarFocus {
  const sample = TEXTS[lang].find((text) => text.focus.themeNo === themeNo)?.focus;
  const theme = THEMES[lang][themeNo - 1];
  if (sample) {
    return {
      themeNo,
      title: sample.title,
      tags: sample.tags,
      explanation: sample.explanation,
      ...(sample.mnemonic ? { mnemonic: sample.mnemonic } : {}),
      exampleIdx: 0,
      exercises,
      outputTask: sample.outputTask,
      outputMarker: sample.outputMarker,
      outputSample: sample.outputSample,
    };
  }
  const title = theme?.title ?? { zh: `主题 ${themeNo}`, en: `Theme ${themeNo}` };
  const points = theme?.points ?? "";
  const goal = theme?.goal ?? { zh: "", en: "" };
  return {
    themeNo,
    title,
    tags: { theme: title },
    explanation: {
      zh: [points, goal.zh].filter(Boolean).join("；"),
      en: [points, goal.en].filter(Boolean).join(" — "),
    },
    exampleIdx: 0,
    exercises,
    outputTask: {
      zh: "用本课语法写一两句话",
      en: "Write one or two sentences using this lesson's grammar",
    },
    outputMarker: [],
    outputSample: "",
  };
}

export function resolveText(
  id: string,
  generatedTexts: Record<string, GeneratedText> = useApp.getState().generatedTexts,
): SessionText | undefined {
  const sample = findText(id);
  if (sample) return sample;
  const generated = generatedTexts[id];
  if (!generated) return undefined;
  return {
    ...generated,
    focus: buildGeneratedFocus(
      generated.lang,
      generated.themeNo,
      generated.sentences,
      generated.exercises,
    ),
  };
}

export function buildSeriesSummary(
  entry: Pick<LibraryEntry, "textId" | "topic" | "series">,
  generatedTexts: Record<string, GeneratedText> = useApp.getState().generatedTexts,
): string {
  const prefix = `Part ${entry.series ?? 1}: `;
  const text = resolveText(entry.textId, generatedTexts);
  if (!text) return `${prefix}${entry.topic}`.slice(0, 500);
  const original = text.sentences.map((sentence) =>
    sentence.tokens.reduce((result, token, index) => {
      const previous = sentence.tokens[index - 1];
      const noSpace = text.lang === "ja" || token.p === true || previous?.join === true;
      return `${result}${result && !noSpace ? " " : ""}${token.s}`;
    }, "")
  ).join(" ");
  return `${prefix}${original}`.slice(0, 500);
}

export type SavedTextRow = {
  id: string;
  language: LangCode;
  theme_no: number;
  topic: string;
  genre: GeneratedText["genre"];
  stage: number;
  fallback_flag: boolean;
  check_report: CheckReport;
  content: {
    title: string;
    words: Record<string, Word>;
    exercises: Exercise[];
    stage: number;
  } | null;
};

export type SavedSentenceRow = {
  idx: number;
  tokens: Token[];
  translation: L10n;
};

export function rebuildGeneratedText(
  row: SavedTextRow,
  sentenceRows: SavedSentenceRow[],
): GeneratedText | undefined {
  const content = row.content;
  if (!content?.title || !content.words || !content.exercises) return undefined;
  const sentences = [...sentenceRows]
    .sort((a, b) => a.idx - b.idx)
    .map((sentence) => ({ tokens: sentence.tokens, tr: sentence.translation }));
  if (!sentences.length) return undefined;
  return {
    id: row.id,
    lang: row.language,
    themeNo: row.theme_no,
    topic: row.topic,
    genre: row.genre,
    title: content.title,
    stage: (content.stage ?? row.stage) as 1 | 2,
    fallback: row.fallback_flag,
    sentences,
    words: content.words,
    exercises: content.exercises,
    report: row.check_report,
  };
}

export async function fetchGeneratedText(id: string): Promise<GeneratedText | undefined> {
  if (!supabase) return undefined;
  const { data: auth, error: authError } = await supabase.auth.getSession();
  if (authError || !auth.session) return undefined;
  const { data: textRow, error: textError } = await supabase
    .from("texts")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (textError || !textRow) return undefined;
  const { data: sentenceRows, error: sentenceError } = await supabase
    .from("text_sentences")
    .select("*")
    .eq("text_id", id)
    .order("idx");
  if (sentenceError || !sentenceRows) return undefined;
  const text = rebuildGeneratedText(
    textRow as unknown as SavedTextRow,
    sentenceRows as unknown as SavedSentenceRow[],
  );
  if (text) useApp.getState().addGeneratedText(text);
  return text;
}

function normalizeLemma(value: string) {
  return value.normalize("NFC").toLowerCase();
}

function normalizeDictionaryLemma(word: Word) {
  const entry = word as Word & { s?: string };
  return normalizeLemma(entry.lemma ?? entry.s ?? entry.id);
}

function wordPosClass(word: Word): WordPosClass | undefined {
  if (word.posClass) return word.posClass;
  const mapped = posLabelClasses(word.pos);
  return mapped.fullyMapped && mapped.classes.length === 1 ? mapped.classes[0] : undefined;
}

function findDictionaryWord(
  lang: LangCode,
  lemma: string,
  posClass: WordPosClass | undefined,
): Word | undefined {
  return Object.values(WORDS[lang]).find((word) => {
    const entry = word as Word & { s?: string };
    return normalizeLemma(entry.lemma ?? entry.s ?? entry.id) === normalizeLemma(lemma) &&
      dictionaryPosMatches(word.pos, posClass);
  });
}

export function dictionaryMatch(lang: LangCode, word: Word): Word | undefined {
  return findDictionaryWord(lang, word.lemma, wordPosClass(word));
}

export function resolveTokenWord(
  token: Token,
  lang: LangCode,
  generatedWords: Record<string, Word> = {},
  customWords: CustomWord[] = [],
): Word | undefined {
  if (!token.w) return undefined;
  const dictionary = WORDS[lang];
  const lemma = token.w.startsWith(`${lang}:`)
    ? token.w.slice(lang.length + 1)
    : token.w;
  const generated = generatedWords[token.w];
  if (generated) {
    const posClass = token.posClass ?? wordPosClass(generated);
    const staticMatch = findDictionaryWord(lang, generated.lemma ?? lemma, posClass);
    if (staticMatch) {
      const hasGeneratedGloss = Boolean(generated.gloss.zh.trim() || generated.gloss.en.trim());
      return {
        ...staticMatch,
        posClass,
        gloss: hasGeneratedGloss
          ? {
            zh: generated.gloss.zh.trim() ? generated.gloss.zh : staticMatch.gloss.zh,
            en: generated.gloss.en.trim() ? generated.gloss.en : staticMatch.gloss.en,
          }
          : staticMatch.gloss,
      };
    }
    return generated;
  }
  if (token.posClass) {
    const staticMatch = findDictionaryWord(lang, lemma, token.posClass);
    if (staticMatch) return { ...staticMatch, posClass: token.posClass };
  } else {
    const direct = dictionary[token.w];
    if (direct) return direct;
    if (!token.w.startsWith(`${lang}:`)) {
      const staticMatch = Object.values(dictionary).find((word) =>
        normalizeDictionaryLemma(word) === normalizeLemma(lemma)
      );
      if (staticMatch) return staticMatch;
    }
  }
  const custom = customWords.find((word) =>
    word.lang === lang &&
    (normalizeLemma(word.lemma ?? word.s) === normalizeLemma(lemma) ||
      normalizeLemma(word.s) === normalizeLemma(token.s))
  );
  if (!custom) return undefined;
  return {
    id: custom.id,
    ...(custom.sourceWordId ? { sourceWordId: custom.sourceWordId } : {}),
    lemma,
    pos: { zh: "自定义词", en: "saved word" },
    gloss: { zh: custom.gloss ?? "", en: custom.gloss ?? "" },
    status: "learning",
  };
}
