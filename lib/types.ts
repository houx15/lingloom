export type LangCode = "ja" | "es" | "fr";
export type UiLang = "zh" | "en";
export type L10n = { zh: string; en: string };
export type Mode = "main" | "light";
export type WordStatus = "new" | "learning" | "mastered";
export type WordPosClass = "noun" | "verb" | "adjective" | "adverb" | "other";

export type Token = {
  /** surface text */
  s: string;
  /** dictionary word id */
  w?: string;
  /** coarse part of speech from generated-text analysis */
  posClass?: WordPosClass;
  /** furigana segments: [base, reading?] */
  ruby?: [string, string?][];
  /** grammar point tag inside the text */
  g?: string;
  /** es: stressed char range [start, end) */
  st?: [number, number];
  /** fr: indices of silent letters */
  sil?: number[];
  /** fr: liaison with next token */
  li?: boolean;
  /** punctuation / no space before */
  p?: boolean;
  /** attaches to next token without space (e.g. j') */
  join?: boolean;
};

export type Sentence = { tokens: Token[]; tr: L10n };

export type Word = {
  id: string;
  sourceWordId?: string;
  posClass?: WordPosClass;
  lemma: string;
  reading?: string;
  pos: L10n;
  gender?: "m" | "f";
  gloss: L10n;
  pitch?: string;
  status: WordStatus;
  mnemonic?: L10n;
  transfer?: L10n;
};

export type Exercise =
  | { kind: "cloze"; prompt: string; options: string[]; answer: string }
  | { kind: "order"; parts: string[]; answer: string[]; joiner: string }
  | { kind: "transform"; from: string; instruction: L10n; answer: string; accept?: string[] };

export type BreakdownRole = "topic" | "time" | "place" | "direction" | "object" | "verb" | "particle" | "modifier" | "predicate";
export type BreakdownPart = { s: string; reading?: string; role: BreakdownRole; label: L10n; note: L10n };
/** Step-by-step dissection of one sentence of the text, plus same-pattern examples. */
export type Breakdown = { sentenceIdx: number; parts: BreakdownPart[]; pattern: L10n; steps: L10n[]; examples: { s: string; tr: L10n; hi: string }[] };
/** Prepared answer for the prototype "Ask AI" panel; `keys` are matched against free questions. */
export type GrammarQA = { q: L10n; a: L10n; keys: string[] };

export type GrammarFocus = {
  themeNo: number;
  title: L10n;
  tags: Record<string, L10n>;
  explanation: L10n;
  mnemonic?: L10n;
  exampleIdx: number;
  exercises: Exercise[];
  outputTask: L10n;
  outputMarker: string[];
  outputSample: string;
  breakdowns?: Breakdown[];
  qa?: GrammarQA[];
};

export type SampleText = {
  id: string;
  lang: LangCode;
  keywords: string[];
  topic: L10n;
  genre: "story" | "dialog" | "diary" | "intro";
  sentences: Sentence[];
  focus: GrammarFocus;
};

export type GenerationGenre = "story" | "dialog" | "diary" | "intro" | "any";
export type CheckItem = {
  q: `Q${number}`;
  pass: boolean;
  mandatory: boolean;
  skipped?: true;
  detail: string;
};
export type PipelineViolation = { sentence?: number; code: string; detail: string };
export type CandidateReport = {
  round: number;
  checks: CheckItem[];
  naturalness: number;
  violations: PipelineViolation[];
};
export type CheckReport = CandidateReport & {
  rounds?: CandidateReport[];
  failureCodes?: string[];
};
export type GeneratedText = {
  id: string;
  lang: LangCode;
  themeNo: number;
  topic: string;
  genre: GenerationGenre;
  title: string;
  stage: 1 | 2;
  fallback: boolean;
  sentences: Sentence[];
  words: Record<string, Word>;
  exercises: Exercise[];
  report: CheckReport;
  saved?: boolean;
};
export type SessionText = SampleText | (GeneratedText & { focus: GrammarFocus });

export type Theme = { no: number; title: L10n; points: string; goal: L10n; level: string; stage: 1 | 2 };

export type IntroItem = { id: string; glyph: string; reading: string; mnemonic: L10n; group: L10n };
export type MinimalPair = { category: L10n; a: string; b: string; ga: L10n; gb: L10n };
