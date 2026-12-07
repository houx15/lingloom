import type { GrammarFocus, L10n, LangCode } from "./types";

export type CorrectionError = { span: string; type: "grammar" | "vocab" | "spelling" | "target"; grammar_point_id: string; explanation: L10n };
export type Correction = { is_correct: boolean; corrected: string; errors: CorrectionError[]; naturalness?: L10n };

/** Prototype stand-in for the LLM correction (F9). Output shape follows the JSON schema in the spec. */
export function mockCorrect(lang: LangCode, input: string, focus: GrammarFocus, requireTarget = true): Correction {
  const s = input.trim();
  if (lang === "es") {
    const m = s.match(/\bgusta\s+(los|las)\b/i);
    if (m) {
      return {
        is_correct: false,
        corrected: s.replace(/\bgusta(\s+(los|las))/i, "gustan$1"),
        errors: [{ span: m[0], type: "grammar", grammar_point_id: "es-t7-gustar", explanation: { zh: "喜欢的东西是复数（los/las …），要用 gustan。", en: "The liked thing is plural (los/las …), so use gustan." } }],
      };
    }
  }
  if (lang === "fr") {
    const m = s.match(/\b(aime|adore|préfère|aimes)\s+(du|de la|des)\b/i);
    if (m) {
      const fix = { du: "le", "de la": "la", des: "les" }[m[2].toLowerCase() as "du" | "de la" | "des"];
      return {
        is_correct: false,
        corrected: s.replace(m[0], `${m[1]} ${fix}`),
        errors: [{ span: m[0], type: "grammar", grammar_point_id: "fr-t7-partitive", explanation: { zh: "aimer 等表达喜好的动词后面用定冠词 le/la/les，不用 du。", en: "After aimer and other liking verbs, use le/la/les, not du." } }],
      };
    }
  }
  if (lang === "ja") {
    const m = s.match(/([^\s、。]+)で\s*(行きます|いきます|来ます|きます)/);
    if (m) {
      return {
        is_correct: false,
        corrected: s.replace(m[0], `${m[1]}へ${m[2]}`),
        errors: [{ span: `${m[1]}で`, type: "grammar", grammar_point_id: "ja-t6-he", explanation: { zh: "表示移动的方向用 へ（或 に），で 表示动作发生的场所。", en: "Use へ (or に) for direction of movement; で marks where an action happens." } }],
      };
    }
  }
  if (requireTarget && focus.outputMarker.length > 0 &&
    !focus.outputMarker.some((m) => s.toLowerCase().includes(m.toLowerCase()))) {
    return {
      is_correct: false,
      corrected: focus.outputSample,
      errors: [{ span: s, type: "target", grammar_point_id: `${lang}-t${focus.themeNo}`, explanation: { zh: `这句没有用到本周语法：${focus.title.zh}。参考改写见上。`, en: `This doesn't use this week's grammar: ${focus.title.en}. See the rewrite above.` } }],
    };
  }
  return { is_correct: true, corrected: s, errors: [], naturalness: { zh: "很自然！", en: "Sounds natural!" } };
}
