import { isAiResult, type AiTask } from "./contracts.ts";
import { resolveRoute } from "./routing.ts";

export type LlmFormat = "anthropic" | "openai";
export type LlmConfig = { format: LlmFormat; baseUrl: string; model: string; apiKey: string };
export type LlmResult = { data: unknown; model: string; attempts: number; ms: number };
export type LlmOptions = { task: AiTask; system: string; user: string; json: true };
export type LlmDependencies = {
  env?: (name: string) => string | undefined;
  fetcher?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
};

export class LlmCallError extends Error {
  constructor(
    readonly model: string,
    readonly attempts: number,
    readonly ms: number,
    readonly code = "upstream_failed",
  ) {
    super(code);
    this.name = "LlmCallError";
  }
}

export class LlmConfigError extends Error {
  constructor() {
    super("llm_config_invalid");
    this.name = "LlmConfigError";
  }
}

export function parseLlmConfigValue(value: string): Pick<LlmConfig, "format" | "baseUrl" | "model"> | null {
  const [format, baseUrl, model, ...rest] = value.trim().split(/[\s,]+/).filter(Boolean);
  if (rest.length || (format !== "anthropic" && format !== "openai") || !baseUrl || !model) return null;
  return { format, baseUrl, model };
}

export function resolveLlmConfig(env: (name: string) => string | undefined): LlmConfig {
  const apiKey = env("LLM_API_KEY");
  if (!apiKey) throw new LlmConfigError();

  let format = env("LLM_FORMAT") || undefined;
  let baseUrl = env("LLM_BASE_URL") || undefined;
  let model = env("LLM_MODEL") || undefined;
  if (!format || !baseUrl || !model) {
    const fallback = env("LLM_CONFIG");
    const parsed = fallback ? parseLlmConfigValue(fallback) : null;
    if (!parsed) throw new LlmConfigError();
    format ??= parsed.format;
    baseUrl ??= parsed.baseUrl;
    model ??= parsed.model;
  }
  if ((format !== "anthropic" && format !== "openai") || !baseUrl || !model) throw new LlmConfigError();
  try {
    const url = new URL(baseUrl);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error();
  } catch {
    throw new LlmConfigError();
  }
  return { format, baseUrl, model, apiKey };
}

export function normalizeEndpoint(format: LlmFormat, baseUrl: string): string {
  const endpoint = baseUrl.trim();
  const path = new URL(endpoint).pathname.replace(/\/+$/, "");
  if (path.endsWith("/messages") || path.endsWith("/chat/completions")) return endpoint;
  const url = new URL(endpoint);
  url.pathname = `${path}${format === "anthropic" ? "/v1/messages" : "/chat/completions"}`;
  return url.toString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function responseText(value: unknown, format: LlmFormat): string | null {
  if (!isRecord(value)) return null;
  if (format === "anthropic") {
    if (!Array.isArray(value.content)) return null;
    const blocks = value.content.filter((block) => isRecord(block) && block.type === "text" && typeof block.text === "string");
    return blocks.length ? blocks.map((block) => String((block as Record<string, unknown>).text)).join("") : null;
  }
  if (!Array.isArray(value.choices) || !isRecord(value.choices[0])) return null;
  const message = value.choices[0].message;
  return isRecord(message) && typeof message.content === "string" ? message.content : null;
}

function shouldFallbackStatus(status: number) {
  return status === 429 || status >= 500;
}

export async function callLLM(options: LlmOptions, dependencies: LlmDependencies = {}): Promise<LlmResult> {
  const env = dependencies.env ?? ((name) => Deno.env.get(name));
  const fetcher = dependencies.fetcher ?? fetch;
  const now = dependencies.now ?? Date.now;
  const started = now();
  let config: LlmConfig;
  try {
    config = resolveLlmConfig(env);
  } catch {
    throw new LlmCallError("unavailable", 0, now() - started, "llm_config_invalid");
  }
  const route = resolveRoute(options.task, config.format, config.model, env);
  let lastModel = config.model;
  let attempts = 0;

  for (const model of route.models) {
    attempts += 1;
    lastModel = model;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), dependencies.timeoutMs ?? route.timeoutMs);
    try {
      const anthropic = config.format === "anthropic";
      const headers: Record<string, string> = anthropic
        ? {
          "content-type": "application/json",
          "x-api-key": config.apiKey,
          "anthropic-version": "2023-06-01",
        }
        : {
          "content-type": "application/json",
          authorization: `Bearer ${config.apiKey}`,
        };
      const body = anthropic
        ? {
          model,
          max_tokens: route.maxTokens,
          system: options.system,
          messages: [{ role: "user", content: options.user }],
        }
        : {
          model,
          max_tokens: route.maxTokens,
          temperature: route.temperature,
          messages: [{ role: "system", content: options.system }, { role: "user", content: options.user }],
          response_format: options.json ? { type: "json_object" } : undefined,
        };
      const response = await fetcher(normalizeEndpoint(config.format, config.baseUrl), {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) {
        if (shouldFallbackStatus(response.status) && attempts < route.models.length) continue;
        throw new LlmCallError(model, attempts, now() - started, "upstream_rejected");
      }
      let providerResponse: unknown;
      try {
        providerResponse = await response.json();
      } catch {
        if (attempts < route.models.length) continue;
        throw new LlmCallError(model, attempts, now() - started, "upstream_invalid_json");
      }
      const content = responseText(providerResponse, config.format);
      if (!content) {
        if (attempts < route.models.length) continue;
        throw new LlmCallError(model, attempts, now() - started, "upstream_invalid_response");
      }
      let data: unknown;
      try {
        data = JSON.parse(content);
      } catch {
        if (attempts < route.models.length) continue;
        throw new LlmCallError(model, attempts, now() - started, "upstream_invalid_json");
      }
      if (!isAiResult(options.task, data)) {
        if (attempts < route.models.length) continue;
        throw new LlmCallError(model, attempts, now() - started, "upstream_invalid_shape");
      }
      return { data, model, attempts, ms: now() - started };
    } catch (error) {
      if (error instanceof LlmCallError) throw error;
      if (attempts < route.models.length) continue;
      throw new LlmCallError(model, attempts, now() - started, controller.signal.aborted ? "upstream_timeout" : "upstream_network_error");
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new LlmCallError(lastModel, attempts, now() - started);
}
