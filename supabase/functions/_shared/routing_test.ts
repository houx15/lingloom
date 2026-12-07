import { assertEquals } from "./test_utils.ts";
import { resolveRoute } from "./routing.ts";

Deno.test("LLM_MODEL_GRADE overrides the configured task route", () => {
  const route = resolveRoute("grade", "anthropic", "default-model", (name) =>
    name === "LLM_MODEL_GRADE" ? "grade-override" : undefined
  );
  assertEquals(route.models, ["grade-override"]);
});
