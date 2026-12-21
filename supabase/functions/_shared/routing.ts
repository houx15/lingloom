// Per-task budgets for the LLM calls. The model is always the one configured for the function
// (LLM_MODEL), whichever API format is used, so a gateway that serves exactly that model always works.

export type AiTask = "ask" | "grade" | "converse" | "safety" | "generate" | "review" | "repair" | "exercise";

export type TaskRoute = { models: string[]; maxTokens: number; temperature: number; timeoutMs: number };

const BUDGETS: Record<AiTask, Omit<TaskRoute, "models">> = {
  ask: { maxTokens: 2000, temperature: 0.3, timeoutMs: 30_000 },
  grade: { maxTokens: 2000, temperature: 0, timeoutMs: 30_000 },
  converse: { maxTokens: 2000, temperature: 0.7, timeoutMs: 20_000 },
  safety: { maxTokens: 1000, temperature: 0, timeoutMs: 10_000 },
  generate: { maxTokens: 4000, temperature: 0.8, timeoutMs: 60_000 },
  review: { maxTokens: 2000, temperature: 0, timeoutMs: 60_000 },
  repair: { maxTokens: 4000, temperature: 0.3, timeoutMs: 60_000 },
  exercise: { maxTokens: 3000, temperature: 0.3, timeoutMs: 60_000 },
};

/** The configured model for the task; only the token budget, temperature and timeout vary per task. */
export function resolveRoute(task: AiTask, model: string): TaskRoute {
  return { models: [model], ...BUDGETS[task] };
}
