import { assert, assertEquals } from "./test_utils.ts";
import {
  isAskResult,
  isConverseResult,
  isGradeResult,
  normalizeAiResult,
} from "./contracts.ts";

Deno.test("ask response contract drops unknown fields and rejects missing fields", () => {
  assert(
    isAskResult({ answer: "Answer", examples: [{ s: "例", tr: "example" }] }),
  );
  const extraFields = {
    answer: "Answer",
    examples: [{ s: "例", tr: "example", extra: true }],
    extra: true,
  };
  assert(isAskResult(extraFields));
  assertEquals(normalizeAiResult("ask", extraFields), {
    answer: "Answer",
    examples: [{ s: "例", tr: "example" }],
  });
  assert(!isAskResult({ answer: "Answer", examples: [{ s: "例" }] }));
  assert(
    !isAskResult({
      answer: "Answer",
      examples: [{ s: "例", tr: "example" }, { s: "例2", tr: "example 2" }, {
        s: "例3",
        tr: "example 3",
      }],
    }),
  );
});

Deno.test("grade response contract validates fields and error types", () => {
  const valid = {
    is_correct: false,
    corrected: "喫茶店へ行きます。",
    errors: [{
      span: "で",
      type: "grammar",
      grammar_point_id: "ja-t6-he",
      explanation: "方向用へ。",
    }],
    naturalness: "自然な表現です。",
  };
  assert(isGradeResult(valid));
  assert(
    isGradeResult({
      ...valid,
      naturalness: undefined,
      extra: true,
      errors: [{ ...valid.errors[0], extra: true }],
    }),
  );
  assertEquals(
    normalizeAiResult("grade", {
      ...valid,
      extra: true,
      errors: [{ ...valid.errors[0], extra: true }],
    }),
    valid,
  );
  assert(!isGradeResult({ ...valid, is_correct: "false" }));
  assert(
    !isGradeResult({
      ...valid,
      errors: [{ ...valid.errors[0], type: "style" }],
    }),
  );
});

Deno.test("conversation response contract defaults missing feedback and drops unknown fields", () => {
  assert(
    isConverseResult({
      reply: "こんにちは。",
      translation: "你好。",
      feedback: null,
    }),
  );
  assert(isConverseResult({
    reply: "こんにちは。",
    translation: "你好。",
    feedback: {
      corrected: "私は学生です。",
      explanation: "这里用は标出主题。",
    },
  }));
  const withoutFeedback = {
    reply: "こんにちは。",
    translation: "你好。",
    extra: true,
  };
  assert(isConverseResult(withoutFeedback));
  assertEquals(normalizeAiResult("converse", withoutFeedback), {
    reply: "こんにちは。",
    translation: "你好。",
    feedback: null,
  });
  assert(isConverseResult({
    reply: "こんにちは。",
    translation: "你好。",
    feedback: {
      corrected: "私は学生です。",
      explanation: "这里用は标出主题。",
      extra: true,
    },
    extra: true,
  }));
  assert(
    !isConverseResult({
      reply: "こんにちは。",
      translation: "你好。",
      feedback: { corrected: "x" },
    }),
  );
});
