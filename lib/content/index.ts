import type { LangCode, SampleText, Word } from "../types.ts";
import { JA_TEXTS, JA_WORDS } from "./ja.ts";
import { ES_TEXTS, ES_WORDS } from "./es.ts";
import { FR_TEXTS, FR_WORDS } from "./fr.ts";

export const WORDS: Record<LangCode, Record<string, Word>> = { ja: JA_WORDS, es: ES_WORDS, fr: FR_WORDS };
export const TEXTS: Record<LangCode, SampleText[]> = { ja: JA_TEXTS, es: ES_TEXTS, fr: FR_TEXTS };

export const ALL_TEXTS: SampleText[] = [...JA_TEXTS, ...ES_TEXTS, ...FR_TEXTS];

export function findText(id: string): SampleText | undefined {
  return ALL_TEXTS.find((t) => t.id === id);
}

/**
 * Stand-in for the generation pipeline: choose the sample that best matches the topic.
 * Texts listed in `done` (already finished by the learner) are only offered again once nothing is left,
 * so an unread sample always comes before a reread whatever the topic matches.
 */
export function pickText(lang: LangCode, topic: string, done: string[] = []): SampleText {
  const q = topic.toLowerCase();
  const list = TEXTS[lang];
  const matches = (t: SampleText) => t.keywords.some((k) => q.includes(k.toLowerCase()));
  const unread = list.filter((t) => !done.includes(t.id));
  return unread.find(matches) ?? unread[0] ?? list.find(matches) ?? list[0];
}

export const LANG_META: Record<LangCode, { name: { zh: string; en: string }; native: string; framework: string; flagText: string }> = {
  ja: { name: { zh: "日语", en: "Japanese" }, native: "日本語", framework: "JLPT", flagText: "あ" },
  es: { name: { zh: "西班牙语", en: "Spanish" }, native: "Español", framework: "CEFR", flagText: "Ñ" },
  fr: { name: { zh: "法语", en: "French" }, native: "Français", framework: "CEFR", flagText: "É" },
};
