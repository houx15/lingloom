import { toKana } from "wanakana";

/** Romaji → kana, also accepting Hepburn "m" for ん before b/p/m (shimbun → しんぶん). */
export function romajiToKana(input: string, ime = false): string {
  const pre = input.replace(/m(?=[bpm])/gi, "n");
  return toKana(pre, ime ? { IMEMode: true } : undefined);
}
