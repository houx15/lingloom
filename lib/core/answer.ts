export type Verdict = "correct" | "near" | "wrong";

const strip = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const norm = (s: string) => s.trim().replace(/\s+/g, " ").replace(/[.!?¡¿。、,]/g, "").toLowerCase();

/** F7 / AC-F7.5 — only missing/wrong accents → "near"; wrong letters → "wrong". */
export function judgeTyped(input: string, answer: string): Verdict {
  const a = norm(input);
  const b = norm(answer);
  if (a === b) return "correct";
  if (strip(a) === strip(b)) return "near";
  return "wrong";
}

export const ACCENT_KEYS: Record<"es" | "fr", string[]> = {
  es: ["á", "é", "í", "ó", "ú", "ñ", "ü", "¿", "¡"],
  fr: ["é", "è", "ê", "à", "ç", "ô", "û", "ï", "ë", "î", "â", "ù"],
};
