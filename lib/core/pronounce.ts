import type { LangCode } from "../types";

export type PronunciationUnit = { text: string; ok: boolean };
export type PronunciationAlignment = {
  units: PronunciationUnit[];
  score: number;
};

export const PRON_SCORE_LANGS: LangCode[] = [];

function normalizeUnit(value: string, lang: LangCode): string {
  let normalized = value.normalize("NFKC").toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, "");
  if (lang === "es" || lang === "fr") {
    normalized = normalized.normalize("NFD").replace(/\p{M}/gu, "");
  }
  if (lang === "ja") {
    normalized = Array.from(normalized, (character) => {
      const code = character.codePointAt(0)!;
      return code >= 0x30a1 && code <= 0x30f6
        ? String.fromCodePoint(code - 0x60)
        : character;
    }).join("");
  }
  return normalized;
}

function targetUnits(target: string, lang: LangCode): string[] {
  const normalized = target.normalize("NFKC");
  if (lang === "ja") {
    return Array.from(normalized).filter((character) =>
      !/[\p{P}\p{S}\s]/u.test(character)
    );
  }
  return normalized.trim().split(/\s+/u).filter((unit) =>
    normalizeUnit(unit, lang).length > 0
  );
}

function transcriptUnits(transcript: string, lang: LangCode): string[] {
  const normalized = transcript.normalize("NFKC");
  if (lang === "ja") {
    return Array.from(normalized).filter((character) =>
      !/[\p{P}\p{S}\s]/u.test(character)
    );
  }
  return normalized.trim().split(/\s+/u).filter((unit) =>
    normalizeUnit(unit, lang).length > 0
  );
}

export function alignPronunciation(
  target: string,
  transcript: string,
  lang: LangCode,
): PronunciationAlignment {
  const expected = targetUnits(target, lang);
  const heard = transcriptUnits(transcript, lang);
  const lcs = Array.from(
    { length: expected.length + 1 },
    () => new Uint16Array(heard.length + 1),
  );
  for (let i = expected.length - 1; i >= 0; i--) {
    for (let j = heard.length - 1; j >= 0; j--) {
      lcs[i]![j] = normalizeUnit(expected[i]!, lang) ===
          normalizeUnit(heard[j]!, lang)
        ? lcs[i + 1]![j + 1]! + 1
        : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const matched = new Set<number>();
  let i = 0;
  let j = 0;
  while (i < expected.length && j < heard.length) {
    if (normalizeUnit(expected[i]!, lang) === normalizeUnit(heard[j]!, lang)) {
      matched.add(i++);
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      i++;
    } else {
      j++;
    }
  }
  const units = expected.map((text, index) => ({ text, ok: matched.has(index) }));
  const score = expected.length
    ? Math.round((matched.size / expected.length) * 100)
    : 0;
  return { units, score };
}
