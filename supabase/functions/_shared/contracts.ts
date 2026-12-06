export type AiTask = "ask" | "grade" | "converse";
export type AskResult = { answer: string; examples: { s: string; tr: string }[] };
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

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, required: string[], optional: string[] = []) {
  const keys = Object.keys(value);
  return required.every((key) => Object.hasOwn(value, key))
    && keys.every((key) => required.includes(key) || optional.includes(key));
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

export function isAskResult(value: unknown): value is AskResult {
  if (!isObject(value) || !hasExactKeys(value, ["answer", "examples"]) || !isString(value.answer) || !Array.isArray(value.examples) || value.examples.length > 2) {
    return false;
  }
  return value.examples.every((example) =>
    isObject(example)
    && hasExactKeys(example, ["s", "tr"])
    && isString(example.s)
    && isString(example.tr)
  );
}

export function isGradeResult(value: unknown): value is GradeResult {
  if (!isObject(value) || !hasExactKeys(value, ["is_correct", "corrected", "errors"], ["naturalness"])) return false;
  if (typeof value.is_correct !== "boolean" || !isString(value.corrected) || !Array.isArray(value.errors)) return false;
  if (Object.hasOwn(value, "naturalness") && !isString(value.naturalness)) return false;
  return value.errors.every((error) => {
    if (!isObject(error) || !hasExactKeys(error, ["span", "type", "grammar_point_id", "explanation"])) return false;
    return isString(error.span)
      && ["grammar", "vocab", "spelling", "target"].includes(String(error.type))
      && isString(error.grammar_point_id)
      && isString(error.explanation);
  });
}

export function isConverseResult(value: unknown): value is ConverseResult {
  if (!isObject(value) || !hasExactKeys(value, ["reply", "translation", "feedback"])) return false;
  if (!isString(value.reply) || !isString(value.translation)) return false;
  if (value.feedback === null) return true;
  return isObject(value.feedback)
    && hasExactKeys(value.feedback, ["corrected", "explanation"])
    && isString(value.feedback.corrected)
    && isString(value.feedback.explanation);
}

export function isAiResult(task: AiTask, value: unknown): value is AskResult | GradeResult | ConverseResult {
  if (task === "ask") return isAskResult(value);
  if (task === "grade") return isGradeResult(value);
  return isConverseResult(value);
}
