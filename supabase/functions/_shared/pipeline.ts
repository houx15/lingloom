import { WORDS } from "../../../lib/content/index.ts";
import {
  coarsePosFromAnalyzer,
  dictionaryPosMatches,
  type CoarsePosClass,
} from "../../../lib/content/pos.ts";
import type {
  CandidateReport,
  CheckItem,
  CheckReport,
  Exercise,
  GeneratedText,
  GenerationGenre,
  L10n,
  LangCode,
  PipelineViolation,
  Token,
  UiLang,
  Word,
} from "../../../lib/types.ts";
import {
  exerciseSystem,
  generateSystem,
  generateUser,
  repairSystem,
  repairUser,
  reviewSystem,
  reviewUser,
  topicSafetySystem,
  type GenConstraints,
  type PointRef,
} from "./gen_prompts.ts";
import { learnerInput } from "./prompts.ts";

export type CatalogPoint = {
  id: string;
  theme: number;
  name: L10n;
  pattern: string;
  gate?: boolean;
  approx?: boolean;
  includes?: string[];
};

export type AnalyzerToken = {
  s: string;
  lemma: string;
  pos: string;
  content: boolean;
  reading?: string;
  ruby?: [string, string?][];
  st?: [number, number];
  sil?: number[];
  li?: boolean;
  p?: boolean;
  join?: boolean;
};

export type AnalyzerSentence = {
  text: string;
  tokens: AnalyzerToken[];
  grammar: { id: string; count: number }[];
};

export type AnalyzerResponse = {
  version: string;
  sentences: AnalyzerSentence[];
};

export type GenRequest = {
  lang: LangCode;
  uiLang: UiLang;
  themeNo: number;
  topic: string;
  genre: GenerationGenre;
  knownLemmas: string[];
  seriesSummary?: string;
};

export type ProgressEvent = {
  step: "safety" | "write" | "annotate" | "check" | "repair" | "exercises" | "save";
  state: "start" | "done";
  round?: number;
};

export type Deps = {
  signal?: AbortSignal;
  llm: (
    task: "safety" | "generate" | "review" | "repair" | "exercise",
    system: string,
    user: string,
  ) => Promise<unknown>;
  analyze: (lang: LangCode, sentences: string[]) => Promise<AnalyzerResponse>;
  catalog: (lang: LangCode) => Promise<CatalogPoint[]>;
  now: () => number;
  emit: (event: ProgressEvent) => void;
};

export type PipelineResult = {
  status: "ok" | "fallback" | "rejected" | "failed";
  text?: GeneratedText;
  report: CheckReport;
};

type DraftSentence = {
  text: string;
  translation: L10n;
  grammar_tags: string[];
};

type Draft = {
  title: string;
  sentences: DraftSentence[];
  glossary: { lemma: string; gloss: L10n }[];
};

type Review = {
  errors: {
    sentence: number;
    span: string;
    type: "grammar" | "off_syllabus";
    issue: string;
  }[];
  naturalness: number;
  naturalness_notes: string[];
  on_topic: boolean;
  genre_match: boolean;
  translation_issues: { sentence: number; lang: UiLang; issue: string }[];
  safe: boolean;
};

type EvaluatedCandidate = {
  draft: Draft;
  analysis: AnalyzerResponse;
  report: CandidateReport;
};

const STAGE_ONE_LAST: Record<LangCode, number> = { ja: 20, es: 13, fr: 12 };
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const normalize = (value: string) => value.normalize("NFC").toLowerCase();

function emptyReport(failureCodes: string[] = []): CheckReport {
  return {
    round: 0,
    checks: [],
    naturalness: 0,
    violations: [],
    rounds: [],
    failureCodes,
  };
}

function failureReport(code: string): CheckReport {
  const violation = { code, detail: code };
  return {
    ...emptyReport([code]),
    violations: [violation],
  };
}

function emit(deps: Deps, event: ProgressEvent) {
  deps.emit(event);
}

async function step<T>(
  deps: Deps,
  name: ProgressEvent["step"],
  action: () => Promise<T>,
  round?: number,
): Promise<T> {
  if (deps.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  emit(deps, { step: name, state: "start", ...(round === undefined ? {} : { round }) });
  try {
    return await action();
  } finally {
    emit(deps, { step: name, state: "done", ...(round === undefined ? {} : { round }) });
  }
}

function isSafetyResult(value: unknown): value is {
  ok: boolean;
  category: string;
  topic_clean: string;
} {
  return isRecord(value) && typeof value.ok === "boolean" &&
    typeof value.category === "string" &&
    typeof value.topic_clean === "string";
}

function isDraft(value: unknown): value is Draft {
  return isRecord(value) && typeof value.title === "string" &&
    Array.isArray(value.sentences) && value.sentences.length > 0 &&
    value.sentences.length <= 20 &&
    value.sentences.every((sentence) =>
      isRecord(sentence) && typeof sentence.text === "string" &&
      sentence.text.length > 0 && sentence.text.length <= 200 &&
      isRecord(sentence.translation) &&
      typeof sentence.translation.zh === "string" &&
      typeof sentence.translation.en === "string" &&
      Array.isArray(sentence.grammar_tags) &&
      sentence.grammar_tags.every((tag) => typeof tag === "string")
    ) &&
    Array.isArray(value.glossary) &&
    value.glossary.every((entry) =>
      isRecord(entry) && typeof entry.lemma === "string" &&
      isRecord(entry.gloss) && typeof entry.gloss.zh === "string" &&
      typeof entry.gloss.en === "string"
    );
}

function isReview(value: unknown): value is Review {
  return isRecord(value) && Array.isArray(value.errors) &&
    value.errors.every((error) =>
      isRecord(error) && typeof error.sentence === "number" &&
      typeof error.span === "string" &&
      (error.type === "grammar" || error.type === "off_syllabus") &&
      typeof error.issue === "string"
    ) &&
    typeof value.naturalness === "number" &&
    Array.isArray(value.naturalness_notes) &&
    value.naturalness_notes.every((note) => typeof note === "string") &&
    typeof value.on_topic === "boolean" &&
    typeof value.genre_match === "boolean" &&
    Array.isArray(value.translation_issues) &&
    value.translation_issues.every((issue) =>
      isRecord(issue) && typeof issue.sentence === "number" &&
      (issue.lang === "zh" || issue.lang === "en") &&
      typeof issue.issue === "string"
    ) &&
    typeof value.safe === "boolean";
}

function validAnalysis(value: unknown, draft: Draft): value is AnalyzerResponse {
  if (!isRecord(value) || typeof value.version !== "string" ||
    !Array.isArray(value.sentences) ||
    value.sentences.length !== draft.sentences.length) return false;
  return value.sentences.every((sentence, index) =>
    isRecord(sentence) && sentence.text === draft.sentences[index].text &&
    Array.isArray(sentence.tokens) &&
    sentence.tokens.every((token) =>
      isRecord(token) && typeof token.s === "string" &&
      typeof token.lemma === "string" && typeof token.pos === "string" &&
      typeof token.content === "boolean"
    ) &&
    Array.isArray(sentence.grammar) &&
    sentence.grammar.every((hit) =>
      isRecord(hit) && typeof hit.id === "string" &&
      typeof hit.count === "number"
    )
  );
}

function refs(points: CatalogPoint[], uiLang: UiLang): PointRef[] {
  return points.map((point) => ({
    id: point.id,
    pattern: point.pattern,
    name: point.name[uiLang],
  }));
}

function makeConstraints(
  request: GenRequest,
  allPoints: CatalogPoint[],
): { constraints: GenConstraints; targets: CatalogPoint[]; allowed: CatalogPoint[]; stage: 1 | 2 } {
  const stage: 1 | 2 = request.themeNo <= STAGE_ONE_LAST[request.lang] ? 1 : 2;
  const targets = allPoints.filter((point) => point.theme === request.themeNo);
  const allowed = allPoints.filter((point) => point.theme <= request.themeNo);
  const constraints: GenConstraints = {
    themeNo: request.themeNo,
    stage,
    targets: refs(targets, request.uiLang),
    allowed: refs(allowed, request.uiLang),
    minTargetUses: stage === 1 ? 3 : 4,
    sentences: stage === 1 ? [3, 6] : [5, 10],
    maxSentenceLen: stage === 1
      ? request.lang === "ja" ? 25 : 12
      : request.lang === "ja" ? 40 : 20,
    newWordBudget: stage === 1 ? 6 : 10,
    topicWordBudget: stage === 1 ? 2 : 0,
    knownLemmas: request.knownLemmas,
    coreCandidates: [],
    genre: request.genre,
    ...(request.seriesSummary ? { seriesSummary: request.seriesSummary } : {}),
  };
  return { constraints, targets, allowed, stage };
}

function checkItem(
  q: CheckItem["q"],
  pass: boolean,
  mandatory: boolean,
  detail: string,
  skipped = false,
): CheckItem {
  return {
    q,
    pass,
    mandatory,
    ...(skipped ? { skipped: true as const } : {}),
    detail,
  };
}

function evaluate(
  request: GenRequest,
  draft: Draft,
  analysis: AnalyzerResponse,
  review: Review | null,
  targets: CatalogPoint[],
  allowed: CatalogPoint[],
  allPoints: CatalogPoint[],
  stage: 1 | 2,
  constraints: GenConstraints,
  round: number,
): CandidateReport {
  const violations: PipelineViolation[] = [];
  const targetIds = new Set(targets.map((point) => point.id));
  const allowedIds = new Set(allowed.map((point) => point.id));
  const pointById = new Map(allPoints.map((point) => [point.id, point]));
  const targetUses = analysis.sentences.reduce(
    (total, sentence) => total + sentence.grammar.reduce(
      (sum, hit) => sum + (targetIds.has(hit.id) ? hit.count : 0),
      0,
    ),
    0,
  );
  const reviewValid = review !== null;
  const gatedOffSyllabus: { sentence: number; id: string }[] = [];
  const reportedOffSyllabus: {
    sentence: number;
    id: string;
    includedIn?: string;
  }[] = [];
  analysis.sentences.forEach((sentence, index) => {
    const hitCounts = new Map(sentence.grammar.map((hit) => [hit.id, hit.count]));
    for (const hit of sentence.grammar) {
      if (hit.count <= 0) continue;
      if (allowedIds.has(hit.id)) continue;
      const catalogPoint = pointById.get(hit.id);
      if (catalogPoint?.gate === false || catalogPoint?.approx === true) {
        reportedOffSyllabus.push({ sentence: index, id: hit.id });
      } else {
        const includedBy = allowed.find((point) => {
          const parentCount = hitCounts.get(point.id) ?? 0;
          return parentCount > 0 && hit.count <= parentCount &&
            point.includes?.includes(hit.id);
        });
        if (includedBy) {
          reportedOffSyllabus.push({
            sentence: index,
            id: hit.id,
            includedIn: includedBy.id,
          });
        } else {
          gatedOffSyllabus.push({ sentence: index, id: hit.id });
        }
      }
    }
  });
  const reviewerOffSyllabus = review?.errors.filter((error) =>
    error.type === "off_syllabus"
  ) ?? [];
  for (const hit of gatedOffSyllabus) {
    violations.push({
      sentence: hit.sentence,
      code: "Q2",
      detail: `Analyzer detected off-syllabus grammar ${hit.id} in sentence ${hit.sentence + 1}.`,
    });
  }
  for (const error of reviewerOffSyllabus) {
    violations.push({
      sentence: error.sentence,
      code: "Q2",
      detail: `Reviewer reported off-syllabus grammar “${error.span}”: ${error.issue}`,
    });
  }
  if (!reviewValid) {
    violations.push({ code: "Q2", detail: "Reviewer response is invalid." });
  }
  if (targetUses < constraints.minTargetUses) {
    violations.push({
      code: "Q1",
      detail: `${targetUses} target grammar hits; require ${constraints.minTargetUses}.`,
    });
  }

  const known = new Set(request.knownLemmas.map(normalize));
  const contentTokens = analysis.sentences.flatMap((sentence) =>
    sentence.tokens.filter((token) => token.content && token.pos !== "PROPN")
  );
  const newLemmas = new Set(
    contentTokens
      .map((token) => normalize(token.lemma))
      .filter((lemma) => !known.has(lemma)),
  );
  const newWordLimit = constraints.newWordBudget + constraints.topicWordBudget;
  const q3Skipped = request.knownLemmas.length < 100;
  const q3Pass = q3Skipped || newLemmas.size <= newWordLimit;
  if (!q3Pass) {
    violations.push({
      code: "Q3",
      detail: `${newLemmas.size} new content lemmas exceeds the budget of ${newWordLimit}.`,
    });
  }

  const knownTokenCount = contentTokens.filter((token) =>
    known.has(normalize(token.lemma))
  ).length;
  const coverage = contentTokens.length === 0
    ? 1
    : knownTokenCount / contentTokens.length;
  const q4Skipped = request.knownLemmas.length < 300;
  const q4Minimum = request.knownLemmas.length >= 800 ? 0.95 : 0.9;
  const q4Pass = q4Skipped || coverage >= q4Minimum;
  if (!q4Pass) {
    violations.push({
      code: "Q4",
      detail: `Known-token coverage ${Math.round(coverage * 100)}% is below ${q4Minimum * 100}%.`,
    });
  }

  const q6Issues: string[] = [];
  if (analysis.sentences.length < constraints.sentences[0] ||
    analysis.sentences.length > constraints.sentences[1]) {
    q6Issues.push(
      `${analysis.sentences.length} sentences is outside ${constraints.sentences[0]}–${constraints.sentences[1]}.`,
    );
  }
  if (stage === 1) {
    analysis.sentences.forEach((sentence, index) => {
      const length = request.lang === "ja"
        ? sentence.tokens.filter((token) => !token.p).map((token) => token.s).join("").length
        : sentence.tokens.filter((token) => !token.p && token.pos !== "PUNCT").length;
      if (length > constraints.maxSentenceLen) {
        q6Issues.push(
          `Sentence ${index + 1} is ${length} units; limit is ${constraints.maxSentenceLen}.`,
        );
      }
    });
  }
  const q6Pass = q6Issues.length === 0;
  if (!q6Pass) {
    for (const issue of q6Issues) violations.push({ code: "Q6", detail: issue });
  }

  const grammarErrors = review?.errors.filter((error) =>
    error.type === "grammar"
  ) ?? [];
  for (const error of grammarErrors) {
    violations.push({
      sentence: error.sentence,
      code: "Q7",
      detail: `Reviewer found grammar error “${error.span}”: ${error.issue}`,
    });
  }
  if (review && !review.safe) {
    violations.push({ code: "Q10", detail: "Reviewer marked the text unsafe." });
  }

  const q7Pass = reviewValid && grammarErrors.length === 0;
  const q8Pass = reviewValid && review.naturalness >= 4;
  const q9Pass = reviewValid && review.on_topic && review.genre_match;
  const q10Pass = reviewValid && review.safe;
  const q12Pass = reviewValid && review.translation_issues.length === 0;
  if (reviewValid && review.naturalness < 4) {
    violations.push({
      code: "Q8",
      detail: `Naturalness ${review.naturalness} is below 4: ${review.naturalness_notes.join("; ")}`,
    });
  } else if (!reviewValid) {
    violations.push({ code: "Q7", detail: "Reviewer response is invalid." });
    violations.push({ code: "Q8", detail: "Reviewer response is invalid." });
    violations.push({ code: "Q9", detail: "Reviewer response is invalid." });
    violations.push({ code: "Q10", detail: "Reviewer response is invalid." });
    violations.push({ code: "Q12", detail: "Reviewer response is invalid." });
  }
  if (reviewValid && (!review.on_topic || !review.genre_match)) {
    violations.push({
      code: "Q9",
      detail: `on_topic=${review.on_topic}, genre_match=${review.genre_match}.`,
    });
  }
  if (reviewValid && review.translation_issues.length > 0) {
    for (const issue of review.translation_issues) {
      violations.push({
        sentence: issue.sentence,
        code: "Q12",
        detail: `${issue.lang} translation: ${issue.issue}`,
      });
    }
  }
  const q11Pass = analysis.sentences.length === draft.sentences.length;
  if (!q11Pass) {
    violations.push({ code: "Q11", detail: "Analyzer sentence count does not match the draft." });
  }

  const checks: CheckItem[] = [
    checkItem("Q1", targetUses >= constraints.minTargetUses, false,
      `${targetUses} target grammar hits; require ${constraints.minTargetUses}.`),
    checkItem("Q2", reviewValid && gatedOffSyllabus.length === 0 && reviewerOffSyllabus.length === 0, true,
      `Reviewer response valid: ${reviewValid}; gated off-syllabus hits: ${gatedOffSyllabus.map((hit) => `s${hit.sentence + 1}:${hit.id}`).join(", ") || "none"}; reported-only hits: ${reportedOffSyllabus.map((hit) => `s${hit.sentence + 1}:${hit.id}${hit.includedIn ? ` (included in ${hit.includedIn})` : ""}`).join(", ") || "none"}; reviewer off-syllabus errors: ${reviewerOffSyllabus.length}.`),
    checkItem("Q3", q3Pass, false,
      q3Skipped
        ? `Skipped: ${request.knownLemmas.length} known lemmas (<100); ${newLemmas.size} unique new content lemmas.`
        : `${newLemmas.size} unique new content lemmas; budget ${newWordLimit}.`,
      q3Skipped),
    checkItem("Q4", q4Pass, false,
      q4Skipped
        ? `Skipped: ${request.knownLemmas.length} known lemmas (<300); coverage ${Math.round(coverage * 100)}%.`
        : `Known-token coverage ${Math.round(coverage * 100)}%; required ${q4Minimum * 100}%.`,
      q4Skipped),
    checkItem("Q5", true, false, "Skipped: no licensed core-word candidates are configured.", true),
    checkItem("Q6", q6Pass, false, q6Issues.join(" ") || "Sentence count and length are within the stage limits."),
    checkItem("Q7", q7Pass, true,
      reviewValid ? `${grammarErrors.length} reviewer grammar errors.` : "Reviewer response is invalid."),
    checkItem("Q8", q8Pass, false,
      reviewValid ? `Naturalness ${review.naturalness}/5.` : "Reviewer response is invalid."),
    checkItem("Q9", q9Pass, false,
      reviewValid ? `on_topic=${review.on_topic}, genre_match=${review.genre_match}.` : "Reviewer response is invalid."),
    checkItem("Q10", q10Pass, true,
      reviewValid ? `safe=${review.safe}.` : "Reviewer response is invalid."),
    checkItem("Q11", q11Pass, true,
      q11Pass ? "All output tokens are taken from the analyzer response." : "Analyzer sentence count mismatch."),
    checkItem("Q12", q12Pass, false,
      reviewValid ? `${review.translation_issues.length} translation issues.` : "Reviewer response is invalid."),
  ];
  return {
    round,
    checks,
    naturalness: review?.naturalness ?? 0,
    violations,
  };
}

function allChecksPass(report: CandidateReport): boolean {
  return report.checks.every((check) => check.skipped || check.pass);
}

function mandatoryChecksPass(report: CandidateReport): boolean {
  return report.checks.every((check) =>
    !check.mandatory || check.skipped || check.pass
  );
}

function softFailureCount(report: CandidateReport): number {
  return report.checks.filter((check) =>
    !check.mandatory && !check.skipped && !check.pass
  ).length;
}

function invalidAnalyzerReport(round: number): CandidateReport {
  return {
    round,
    checks: [
      checkItem("Q11", false, true, "Analyzer response did not match the candidate sentences."),
    ],
    naturalness: 0,
    violations: [{
      code: "Q11",
      detail: "Analyzer response did not match the candidate sentences.",
    }],
  };
}

function candidateWord(
  token: AnalyzerToken,
  lang: LangCode,
  glossary: Draft["glossary"],
): Word {
  const labels: Record<string, L10n> = {
    NOUN: { zh: "名词", en: "noun" },
    VERB: { zh: "动词", en: "verb" },
    AUX: { zh: "动词", en: "verb" },
    ADJ: { zh: "形容词", en: "adjective" },
    ADV: { zh: "副词", en: "adverb" },
    PRON: { zh: "代词", en: "pronoun" },
    ADP: { zh: "介词", en: "preposition" },
    DET: { zh: "限定词", en: "determiner" },
    CCONJ: { zh: "连词", en: "conjunction" },
    SCONJ: { zh: "从属连词", en: "subordinating conjunction" },
    PART: { zh: "助词", en: "particle" },
  };
  const entry = glossary.find((item) =>
    normalize(item.lemma) === normalize(token.lemma)
  );
  return {
    id: token.lemma,
    posClass: coarsePosFromAnalyzer(token.pos),
    lemma: token.lemma,
    ...(token.reading ? { reading: token.reading } : {}),
    pos: labels[token.pos] ?? { zh: "表达", en: "expression" },
    gloss: entry?.gloss ?? { zh: "", en: "" },
    status: "new",
  };
}

function dictionaryPosMismatch(
  lang: LangCode,
  lemma: string,
  posClass: CoarsePosClass,
): boolean {
  const matches = Object.values(WORDS[lang]).filter((word) =>
    normalize(word.lemma ?? word.id) === normalize(lemma)
  );
  return matches.length > 0 && matches.every((word) =>
    !dictionaryPosMatches(word.pos, posClass)
  );
}

function copyToken(
  source: AnalyzerToken,
  lang: LangCode,
  known: Set<string>,
  words: Record<string, Word>,
  glossary: Draft["glossary"],
): Token {
  const token: Token = { s: source.s };
  const posClass = coarsePosFromAnalyzer(source.pos);
  if (source.content) token.posClass = posClass;
  if (source.content && source.pos !== "PROPN") {
    const id = `${lang}:${source.lemma}`;
    token.w = id;
    const isKnownLemma = known.has(normalize(source.lemma));
    const hasGloss = glossary.some((item) =>
      normalize(item.lemma) === normalize(source.lemma) &&
      Boolean(item.gloss.zh.trim() || item.gloss.en.trim())
    );
    if (
      !isKnownLemma ||
      (hasGloss && dictionaryPosMismatch(lang, source.lemma, posClass))
    ) {
      words[id] ??= candidateWord(source, lang, glossary);
    }
  }
  if (source.ruby) token.ruby = source.ruby;
  if (source.st) token.st = source.st;
  if (source.sil) token.sil = source.sil;
  if (source.li) token.li = true;
  if (source.p) token.p = true;
  if (source.join) token.join = true;
  return token;
}

function buildGeneratedText(
  request: GenRequest,
  topic: string,
  genre: GenerationGenre,
  stage: 1 | 2,
  fallback: boolean,
  draft: Draft,
  analysis: AnalyzerResponse,
  exercises: Exercise[],
  report: CheckReport,
): GeneratedText {
  const known = new Set(request.knownLemmas.map(normalize));
  const words: Record<string, Word> = {};
  const sentences = draft.sentences.map((sentence, index) => ({
    tokens: analysis.sentences[index].tokens.map((token) =>
      copyToken(token, request.lang, known, words, draft.glossary)
    ),
    tr: sentence.translation,
  }));
  return {
    id: crypto.randomUUID(),
    lang: request.lang,
    themeNo: request.themeNo,
    topic,
    genre,
    title: draft.title,
    stage,
    fallback,
    sentences,
    words,
    exercises,
    report,
  };
}

function isValidExercise(value: unknown, lang: LangCode): value is Exercise {
  if (!isRecord(value) || typeof value.kind !== "string") return false;
  if (value.kind === "cloze") {
    return typeof value.prompt === "string" &&
      value.prompt.split("___").length - 1 === 1 &&
      Array.isArray(value.options) &&
      value.options.length >= 2 && value.options.length <= 3 &&
      value.options.every((option) => typeof option === "string") &&
      new Set(value.options).size === value.options.length &&
      typeof value.answer === "string" &&
      value.options.includes(value.answer);
  }
  if (value.kind === "order") {
    if (!Array.isArray(value.parts) || value.parts.length < 3 ||
      !value.parts.every((part) => typeof part === "string") ||
      !Array.isArray(value.answer) ||
      !value.answer.every((part) => typeof part === "string") ||
      value.parts.length !== value.answer.length) return false;
    const sortedParts = [...value.parts].sort();
    const sortedAnswer = [...value.answer].sort();
    return JSON.stringify(sortedParts) === JSON.stringify(sortedAnswer) &&
      JSON.stringify(value.parts) !== JSON.stringify(value.answer) &&
      value.joiner === (lang === "ja" ? "" : " ");
  }
  if (value.kind === "transform") {
    return typeof value.from === "string" && value.from.trim().length > 0 &&
      typeof value.answer === "string" && value.answer.trim().length > 0 &&
      value.answer !== value.from &&
      isRecord(value.instruction) &&
      typeof value.instruction.zh === "string" &&
      value.instruction.zh.trim().length > 0 &&
      typeof value.instruction.en === "string" &&
      value.instruction.en.trim().length > 0 &&
      (value.accept === undefined ||
        (Array.isArray(value.accept) &&
          value.accept.every((answer) => typeof answer === "string")));
  }
  return false;
}

export async function runPipeline(
  request: GenRequest,
  deps: Deps,
): Promise<PipelineResult> {
  const startedAt = deps.now();
  const reports: CandidateReport[] = [];
  const failureCodes: string[] = [];
  let topic = request.topic;
  let safety: { ok: boolean; category: string; topic_clean: string };
  try {
    safety = await step(deps, "safety", () =>
      deps.llm("safety", topicSafetySystem(), learnerInput(request.topic))
    ) as typeof safety;
  } catch {
    return {
      status: "failed",
      report: failureReport(deps.signal?.aborted ? "client_aborted" : "safety_failed"),
    };
  }
  if (!isSafetyResult(safety)) {
    return { status: "failed", report: failureReport("safety_invalid_shape") };
  }
  if (!safety.ok) {
    return { status: "rejected", report: emptyReport() };
  }
  topic = safety.topic_clean;

  let allPoints: CatalogPoint[];
  try {
    allPoints = await deps.catalog(request.lang);
  } catch {
    return { status: "failed", report: failureReport("catalog_failed") };
  }
  if (!Array.isArray(allPoints)) {
    return { status: "failed", report: failureReport("catalog_invalid_shape") };
  }
  const { constraints, targets, allowed, stage: levelStage } = makeConstraints(
    request,
    allPoints,
  );
  if (targets.length === 0) {
    return { status: "failed", report: failureReport("theme_has_no_targets") };
  }

  let draft: Draft | undefined;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let generated: unknown;
    try {
      generated = await step(deps, "write", () =>
        deps.llm(
          "generate",
          generateSystem(request.lang, request.uiLang, constraints),
          generateUser(topic, request.genre, request.seriesSummary),
        )
      );
    } catch {
      failureCodes.push("write_failed");
      continue;
    }
    if (isDraft(generated)) {
      draft = generated;
      break;
    }
    failureCodes.push("candidate_invalid_shape");
  }
  if (!draft) {
    return {
      status: "failed",
      report: {
        ...failureReport("candidate_invalid_shape"),
        failureCodes: [...failureCodes],
      },
    };
  }

  const evaluated: EvaluatedCandidate[] = [];
  let repairRound = 0;
  while (true) {
    let analysis: unknown;
    try {
      analysis = await step(deps, "annotate", () =>
        deps.analyze(request.lang, draft!.sentences.map((sentence) => sentence.text))
      );
    } catch {
      failureCodes.push("analyzer_failed");
      break;
    }
    if (!validAnalysis(analysis, draft)) {
      failureCodes.push("analyzer_contract_mismatch");
      reports.push(invalidAnalyzerReport(repairRound));
      break;
    }

    const reviewSystemPrompt = reviewSystem(
      request.lang,
      request.uiLang,
      refs(allowed, request.uiLang),
      refs(targets, request.uiLang),
    );
    const reviewUserPrompt = reviewUser(topic, request.genre, {
      sentences: draft.sentences.map((sentence) => ({
        text: sentence.text,
        translation: sentence.translation,
      })),
      genre: request.genre,
    });
    let rawReview: unknown = null;
    let reviewCallFailed = false;
    for (let reviewAttempt = 0; reviewAttempt < 2; reviewAttempt += 1) {
      try {
        rawReview = await step(deps, "check", () =>
          deps.llm("review", reviewSystemPrompt, reviewUserPrompt)
        );
      } catch {
        reviewCallFailed = true;
        rawReview = null;
      }
      if (isReview(rawReview)) break;
    }
    const review = isReview(rawReview) ? rawReview : null;
    if (!review) {
      if (reviewCallFailed) failureCodes.push("review_failed");
      failureCodes.push("review_invalid");
    }
    const report = evaluate(
      request,
      draft,
      analysis,
      review,
      targets,
      allowed,
      allPoints,
      levelStage,
      constraints,
      repairRound,
    );
    reports.push(report);
    evaluated.push({ draft, analysis, report });
    if (!review) break;
    if (allChecksPass(report)) break;
    if (repairRound >= 3 || deps.now() - startedAt > 130_000 ||
      130_000 - (deps.now() - startedAt) < 35_000 ||
      report.violations.length === 0) break;

    repairRound += 1;
    let repaired: unknown;
    try {
      repaired = await step(deps, "repair", () =>
        deps.llm(
          "repair",
          repairSystem(request.lang, request.uiLang, constraints),
          repairUser(
            topic,
            JSON.stringify(draft),
            report.violations,
            request.seriesSummary,
          ),
        ),
        repairRound,
      );
    } catch {
      failureCodes.push("repair_failed");
      break;
    }
    if (!isDraft(repaired)) {
      failureCodes.push("repair_invalid_shape");
      reports.push({
        round: repairRound,
        checks: [
          checkItem("Q11", false, true, "Repair response did not match the draft schema."),
        ],
        naturalness: 0,
        violations: [{
          code: "Q11",
          detail: "Repair response did not match the draft schema.",
        }],
      });
      break;
    }
    draft = repaired;
  }

  const passingMandatory = evaluated.filter((candidate) =>
    mandatoryChecksPass(candidate.report)
  );
  if (passingMandatory.length === 0) {
    const failedReport = reports[reports.length - 1] ?? emptyReport();
    return {
      status: "failed",
      report: {
        ...failedReport,
        rounds: reports,
        failureCodes,
      },
    };
  }

  const firstPerfect = passingMandatory.find((candidate) =>
    allChecksPass(candidate.report)
  );
  const chosen = firstPerfect ?? passingMandatory.reduce((best, candidate) =>
    softFailureCount(candidate.report) <= softFailureCount(best.report)
      ? candidate
      : best
  );
  const status = firstPerfect ? "ok" : "fallback";
  let report: CheckReport = {
    ...chosen.report,
    rounds: reports,
    failureCodes,
  };
  let exercises: Exercise[] = [];
  try {
    const generated = await step(deps, "exercises", () =>
      deps.llm(
        "exercise",
        exerciseSystem(request.lang, request.uiLang, refs(targets, request.uiLang)),
        `<text>\n${chosen.draft.sentences.map((sentence) => sentence.text).join("\n")}\n</text>`,
      )
    );
    exercises = isRecord(generated) && Array.isArray(generated.exercises)
      ? generated.exercises.filter((exercise) =>
        isValidExercise(exercise, request.lang)
      ) as Exercise[]
      : [];
  } catch {
    failureCodes.push("exercise_failed");
    report = { ...report, failureCodes };
  }
  const text = buildGeneratedText(
    request,
    topic,
    request.genre,
    levelStage,
    status === "fallback",
    chosen.draft,
    chosen.analysis,
    exercises,
    report,
  );
  return { status, text, report };
}
