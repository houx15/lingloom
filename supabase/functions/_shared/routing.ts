// Model routing for the `ai` Edge Function. Each task lists models in preference order;
// the gateway falls through to the next on 429/5xx/timeout/invalid JSON.
// maxTokens includes the model's thinking tokens, so budgets are well above the visible JSON size.

export type AiTask = "ask" | "grade" | "converse" | "safety" | "generate" | "review" | "repair" | "exercise";

export type TaskRoute = { models: string[]; maxTokens: number; temperature: number; timeoutMs: number };

export const ANTHROPIC_ROUTES: Record<AiTask, TaskRoute> = {
  ask: { models: ["claude-sonnet-5-5", "claude-opus-5-5"], maxTokens: 2000, temperature: 0.3, timeoutMs: 30_000 },
  grade: { models: ["claude-sonnet-5-5", "claude-opus-5-5"], maxTokens: 2000, temperature: 0, timeoutMs: 30_000 },
  converse: { models: ["claude-sonnet-5-5", "claude-haiku-5-5"], maxTokens: 2000, temperature: 0.7, timeoutMs: 20_000 },
  safety: { models: ["claude-haiku-5-5", "claude-sonnet-5-5"], maxTokens: 1000, temperature: 0, timeoutMs: 10_000 },
  generate: { models: ["claude-sonnet-5-5", "claude-opus-5-5"], maxTokens: 4000, temperature: 0.8, timeoutMs: 60_000 },
  review: { models: ["claude-opus-5-5", "claude-sonnet-5-5"], maxTokens: 2000, temperature: 0, timeoutMs: 60_000 },
  repair: { models: ["claude-sonnet-5-5", "claude-opus-5-5"], maxTokens: 4000, temperature: 0.3, timeoutMs: 60_000 },
  exercise: { models: ["claude-sonnet-5-5", "claude-opus-5-5"], maxTokens: 3000, temperature: 0.3, timeoutMs: 60_000 },
};

/**
 * Resolve the model list for a task.
 * - `LLM_MODEL_<TASK>` (e.g. LLM_MODEL_GRADE) overrides with a single model for any format.
 * - Anthropic format uses ANTHROPIC_ROUTES.
 * - OpenAI-compatible format uses the configured default model only (vendor model names are unknown).
 */
export function resolveRoute(task: AiTask, format: "anthropic" | "openai", defaultModel: string, env: (k: string) => string | undefined): TaskRoute {
  const base = ANTHROPIC_ROUTES[task];
  const override = env(`LLM_MODEL_${task.toUpperCase()}`);
  if (override) return { ...base, models: [override] };
  if (format === "anthropic") return base;
  return { ...base, models: [defaultModel] };
}
