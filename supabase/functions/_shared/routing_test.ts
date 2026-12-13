import { assertEquals } from "./test_utils.ts";
import { resolveRoute } from "./routing.ts";

Deno.test("LLM_MODEL_GRADE overrides the configured task route", () => {
  const route = resolveRoute("grade", "anthropic", "default-model", (name) =>
    name === "LLM_MODEL_GRADE" ? "grade-override" : undefined
  );
  assertEquals(route.models, ["grade-override"]);
});

Deno.test("exercise follows the repair route with a 3000 token budget", () => {
  assertEquals(
    resolveRoute("exercise", "anthropic", "default-model", () => undefined),
    {
      models: ["claude-sonnet-5-5", "claude-opus-5-5"],
      maxTokens: 3000,
      temperature: 0.3,
      timeoutMs: 60_000,
    },
  );
});
