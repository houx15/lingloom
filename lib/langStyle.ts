import type { LangCode } from "./types";

export const LANG_SOFT: Record<LangCode, string> = { ja: "bg-ja-soft", es: "bg-es-soft", fr: "bg-fr-soft" };
export const LANG_SOLID: Record<LangCode, string> = { ja: "bg-ja", es: "bg-es", fr: "bg-fr" };
export const LANG_TEXT: Record<LangCode, string> = { ja: "text-ja", es: "text-es", fr: "text-fr" };
export const LANG_VAR: Record<LangCode, string> = { ja: "var(--color-ja)", es: "var(--color-es)", fr: "var(--color-fr)" };
export const LANG_FONT: Record<LangCode, string> = { ja: "font-jp", es: "", fr: "" };
