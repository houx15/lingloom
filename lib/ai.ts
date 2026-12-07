"use client";

import type { Correction, CorrectionError } from "./correct";
import { TEXTS } from "./content";
import { THEMES } from "./content/themes";
import { supabase } from "./supabase";
import type { GrammarFocus, LangCode, L10n, Sentence, UiLang } from "./types";

type GrammarContext = {
  pointId: string;
  title: string;
  explanation: string;
  examples: string[];
  allowedPoints: string[];
  targetRequired?: boolean;
  task?: string;
};
export type AiExample = { s: string; tr: string };
export type AiAnswer = { answer: string; examples: AiExample[] };
export type ConversationTurn = { role: "learner" | "assistant"; text: string };
export type ConversationResult = { reply: string; translation: string; feedback: null | { corrected: string; explanation: string } };
export type ConversationContext = { scenario: string; role: string; allowedPoints: string[]; knownWords: string[] };

type AiEnvelope<T> = { data: T; model: string; attempts: number; ms: number };
type AiTask = "ask" | "grade" | "converse";

const POINT_ALIASES: Partial<Record<LangCode, Record<string, string>>> = {
  es: { gusta: "gustar" },
  fr: { part: "partitive" },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEnvelope<T>(value: unknown, dataGuard: (data: unknown) => data is T): value is AiEnvelope<T> {
  return isRecord(value)
    && typeof value.model === "string"
    && typeof value.attempts === "number"
    && typeof value.ms === "number"
    && dataGuard(value.data);
}

function isAskAnswer(value: unknown): value is AiAnswer {
  return isRecord(value)
    && typeof value.answer === "string"
    && Array.isArray(value.examples)
    && value.examples.every((example) => isRecord(example) && typeof example.s === "string" && typeof example.tr === "string");
}

function isGrade(value: unknown): value is {
  is_correct: boolean;
  corrected: string;
  errors: { span: string; type: CorrectionError["type"]; grammar_point_id: string; explanation: string }[];
  naturalness?: string;
} {
  return isRecord(value)
    && typeof value.is_correct === "boolean"
    && typeof value.corrected === "string"
    && Array.isArray(value.errors)
    && value.errors.every((error) => isRecord(error)
      && typeof error.span === "string"
      && ["grammar", "vocab", "spelling", "target"].includes(String(error.type))
      && typeof error.grammar_point_id === "string"
      && typeof error.explanation === "string")
    && (value.naturalness === undefined || typeof value.naturalness === "string");
}

function isConversation(value: unknown): value is ConversationResult {
  return isRecord(value)
    && typeof value.reply === "string"
    && typeof value.translation === "string"
    && (value.feedback === null || (isRecord(value.feedback)
      && typeof value.feedback.corrected === "string"
      && typeof value.feedback.explanation === "string"));
}

async function requestAi<T>(
  task: AiTask,
  payload: { lang: LangCode; uiLang: UiLang; context: unknown; input: string; history?: ConversationTurn[] },
  dataGuard: (value: unknown) => value is T,
): Promise<T | null> {
  const endpoint = process.env.NEXT_PUBLIC_AI_URL
    ?? (process.env.NEXT_PUBLIC_SUPABASE_URL
      ? `${process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, "")}/functions/v1/ai`
      : null);
  if (!endpoint || !supabase) return null;
  try {
    const { data, error } = await supabase.auth.getSession();
    const accessToken = data.session?.access_token;
    if (error || !accessToken) return null;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
        "content-type": "application/json",
      },
      body: JSON.stringify({ task, ...payload }),
    });
    if (!response.ok) return null;
    const envelope: unknown = await response.json();
    return isEnvelope(envelope, dataGuard) ? envelope.data : null;
  } catch {
    return null;
  }
}

function sentenceSurface(sentence: Sentence, lang: LangCode) {
  return sentence.tokens
    .map((token, index) => (lang === "ja" || token.p || index === 0 || sentence.tokens[index - 1].join ? token.s : ` ${token.s}`))
    .join("");
}

export function buildAllowedGrammarPoints(lang: LangCode, themeNo: number) {
  const aliases = POINT_ALIASES[lang] ?? {};
  const points = new Set<string>();
  for (const theme of THEMES[lang]) {
    if (theme.no <= themeNo) points.add(`${lang}-t${theme.no}`);
  }
  for (const text of TEXTS[lang]) {
    if (text.focus.themeNo > themeNo) continue;
    points.add(`${lang}-t${text.focus.themeNo}`);
    for (const tag of Object.keys(text.focus.tags)) {
      points.add(`${lang}-t${text.focus.themeNo}-${aliases[tag] ?? tag}`);
    }
  }
  return [...points].slice(0, 100);
}

export function buildGrammarContext(
  lang: LangCode,
  uiLang: UiLang,
  focus: GrammarFocus,
  sentences?: Sentence[],
  targetRequired?: boolean,
): GrammarContext {
  const relatedText = TEXTS[lang].find((text) => text.focus.themeNo === focus.themeNo);
  const examples = (sentences ?? relatedText?.sentences ?? []).slice(0, 5).map((sentence) => sentenceSurface(sentence, lang));
  return {
    pointId: `${lang}-t${focus.themeNo}`,
    title: focus.title[uiLang],
    explanation: focus.explanation[uiLang],
    examples,
    allowedPoints: buildAllowedGrammarPoints(lang, focus.themeNo),
    ...(targetRequired === undefined ? {} : { targetRequired }),
  };
}

export function localizeExplanation(text: string, uiLang: UiLang): L10n {
  return uiLang === "zh" ? { zh: text, en: text } : { en: text, zh: text };
}

export async function askAI(
  lang: LangCode,
  uiLang: UiLang,
  focus: GrammarFocus,
  question: string,
  sentences?: Sentence[],
): Promise<AiAnswer | null> {
  return requestAi(
    "ask",
    {
      lang,
      uiLang,
      context: buildGrammarContext(lang, uiLang, focus, sentences),
      input: question,
    },
    isAskAnswer,
  );
}

export async function gradeOutput(
  lang: LangCode,
  uiLang: UiLang,
  focus: GrammarFocus,
  input: string,
  sentences?: Sentence[],
  targetRequired = true,
  task?: string,
): Promise<Correction | null> {
  const result = await requestAi(
    "grade",
    {
      lang,
      uiLang,
      context: {
        ...buildGrammarContext(lang, uiLang, focus, sentences, targetRequired),
        ...(task === undefined ? {} : { task }),
      },
      input,
    },
    isGrade,
  );
  if (!result) return null;
  return {
    is_correct: result.is_correct,
    corrected: result.corrected,
    errors: result.errors.map((error) => ({
      ...error,
      explanation: localizeExplanation(error.explanation, uiLang),
    })),
    ...(result.naturalness ? { naturalness: localizeExplanation(result.naturalness, uiLang) } : {}),
  };
}

export async function converseTurn(
  lang: LangCode,
  uiLang: UiLang,
  context: ConversationContext,
  input: string,
  history: ConversationTurn[],
): Promise<ConversationResult | null> {
  return requestAi("converse", { lang, uiLang, context, input, history: history.slice(-12) }, isConversation);
}
