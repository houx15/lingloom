export type AiTask = "ask" | "grade" | "converse";
export type AskResult = {
  answer: string;
  examples: { s: string; tr: string }[];
};
export type GradeResult = {
  is_correct: boolean;
  corrected: string;
  errors: {
    span: string;
    type: "grammar" | "vocab" | "spelling" | "target";
    grammar_point_id: string;
    explanation: string;
  }[];
  naturalness?: string;
};
export type ConverseResult = {
  reply: string;
  translation: string;
  feedback: null | { corrected: string; explanation: string };
};

export type AiResult = AskResult | GradeResult | ConverseResult;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function normalizeAskResult(value: unknown): AskResult | null {
  if (
    !isObject(value) || !isString(value.answer) ||
    !Array.isArray(value.examples) || value.examples.length > 2
  ) {
    return null;
  }
  const examples: AskResult["examples"] = [];
  for (const example of value.examples) {
    if (!isObject(example) || !isString(example.s) || !isString(example.tr)) {
      return null;
    }
    examples.push({ s: example.s, tr: example.tr });
  }
  return { answer: value.answer, examples };
}

function normalizeGradeResult(value: unknown): GradeResult | null {
  if (
    !isObject(value) || typeof value.is_correct !== "boolean" ||
    !isString(value.corrected) || !Array.isArray(value.errors)
  ) {
    return null;
  }
  if (value.naturalness !== undefined && !isString(value.naturalness)) {
    return null;
  }
  const errors: GradeResult["errors"] = [];
  for (const error of value.errors) {
    if (
      !isObject(error) ||
      !isString(error.span) ||
      !["grammar", "vocab", "spelling", "target"].includes(
        String(error.type),
      ) ||
      !isString(error.grammar_point_id) ||
      !isString(error.explanation)
    ) return null;
    errors.push({
      span: error.span,
      type: error.type as GradeResult["errors"][number]["type"],
      grammar_point_id: error.grammar_point_id,
      explanation: error.explanation,
    });
  }
  return {
    is_correct: value.is_correct,
    corrected: value.corrected,
    errors,
    ...(typeof value.naturalness === "string"
      ? { naturalness: value.naturalness }
      : {}),
  };
}

function normalizeConverseResult(value: unknown): ConverseResult | null {
  if (
    !isObject(value) || !isString(value.reply) || !isString(value.translation)
  ) return null;
  if (value.feedback === undefined || value.feedback === null) {
    return {
      reply: value.reply,
      translation: value.translation,
      feedback: null,
    };
  }
  if (
    !isObject(value.feedback) ||
    !isString(value.feedback.corrected) ||
    !isString(value.feedback.explanation)
  ) return null;
  return {
    reply: value.reply,
    translation: value.translation,
    feedback: {
      corrected: value.feedback.corrected,
      explanation: value.feedback.explanation,
    },
  };
}

export function normalizeAiResult(
  task: AiTask,
  value: unknown,
): AiResult | null {
  if (task === "ask") return normalizeAskResult(value);
  if (task === "grade") return normalizeGradeResult(value);
  return normalizeConverseResult(value);
}

export function isAskResult(value: unknown): value is AskResult {
  return normalizeAskResult(value) !== null;
}

export function isGradeResult(value: unknown): value is GradeResult {
  return normalizeGradeResult(value) !== null;
}

export function isConverseResult(value: unknown): value is ConverseResult {
  return normalizeConverseResult(value) !== null;
}

export function isAiResult(
  task: AiTask,
  value: unknown,
): value is AskResult | GradeResult | ConverseResult {
  return normalizeAiResult(task, value) !== null;
}
