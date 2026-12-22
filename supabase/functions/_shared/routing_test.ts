import { assertEquals } from "./test_utils.ts";
import { resolveRoute } from "./routing.ts";

Deno.test("uses the configured model for every task, whatever the vendor", () => {
  for (const model of ["qwen-plus", "my-model", "claude-sonnet-5-5"]) {
    for (const task of ["ask", "grade", "converse", "safety", "generate", "review", "repair", "exercise"] as const) {
      assertEquals(resolveRoute(task, model).models, [model]);
    }
  }
});

Deno.test("keeps the per-task budgets", () => {
  assertEquals(resolveRoute("exercise", "default-model"), {
    models: ["default-model"],
    maxTokens: 3000,
    temperature: 0.3,
    timeoutMs: 60_000,
  });
  assertEquals(resolveRoute("generate", "default-model").maxTokens, 4000);
  assertEquals(resolveRoute("safety", "default-model").timeoutMs, 10_000);
});
