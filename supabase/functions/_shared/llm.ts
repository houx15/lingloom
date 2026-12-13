import { type AiTask, normalizeAiResult } from "./contracts.ts";
import { resolveRoute, type AiTask as RouteTask } from "./routing.ts";

export type LlmFormat = "anthropic" | "openai";
export type LlmConfig = {
  format: LlmFormat;
  baseUrl: string;
  model: string;
  apiKey: string;
};
export type LlmResult = {
  data: unknown;
  model: string;
  attempts: number;
  ms: number;
  failureReasons: string[];
};
export type LlmOptions = {
  task: RouteTask;
  system: string;
  user: string;
  json: true;
};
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
    readonly failureReasons: string[] = [],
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

export function parseLlmConfigValue(
  value: string,
): Pick<LlmConfig, "format" | "baseUrl" | "model"> | null {
  const [format, baseUrl, model, ...rest] = value.trim().split(/[\s,]+/).filter(
    Boolean,
  );
  if (
    rest.length || (format !== "anthropic" && format !== "openai") ||
    !baseUrl || !model
  ) return null;
  return { format, baseUrl, model };
}

export function resolveLlmConfig(
  env: (name: string) => string | undefined,
): LlmConfig {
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
  if ((format !== "anthropic" && format !== "openai") || !baseUrl || !model) {
    throw new LlmConfigError();
  }
  if (!isAllowedUrl(baseUrl)) {
    throw new LlmConfigError();
  }
  return { format, baseUrl, model, apiKey };
}

export function isAllowedUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname));
  } catch {
    return false;
  }
}

export function normalizeEndpoint(format: LlmFormat, baseUrl: string): string {
  const endpoint = baseUrl.trim();
  const url = new URL(endpoint);
  const path = url.pathname.replace(/\/+$/, "");
  if (path.endsWith("/messages") || path.endsWith("/chat/completions")) {
    return endpoint;
  }
  const suffix = format === "anthropic"
    ? path.endsWith("/v1") ? "/messages" : "/v1/messages"
    : "/chat/completions";
  url.pathname = `${path}${suffix}`;
  return url.toString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function responseText(value: unknown, format: LlmFormat): string | null {
  if (!isRecord(value)) return null;
  if (format === "anthropic") {
    if (!Array.isArray(value.content)) return null;
    const blocks = value.content.filter((block) =>
      isRecord(block) && block.type === "text" && typeof block.text === "string"
    );
    return blocks.length
      ? blocks.map((block) => String((block as Record<string, unknown>).text))
        .join("")
      : null;
  }
  if (!Array.isArray(value.choices) || !isRecord(value.choices[0])) return null;
  const message = value.choices[0].message;
  return isRecord(message) && typeof message.content === "string"
    ? message.content
    : null;
}

function shouldFallbackStatus(status: number) {
  return status === 429 || status >= 500;
}

function stoppedAtTokenLimit(value: unknown): boolean {
  return isRecord(value) && value.stop_reason === "max_tokens";
}

function extractJsonObject(text: string): string | null {
  const start = text.indexOf("{");
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const character = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === "{") depth += 1;
    else if (character === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  const candidate = text.slice(start).trimEnd();
  if (depth === 1 && !inString && candidate.endsWith("}")) {
    return `${candidate}}`;
  }
  return null;
}

export async function callLLM(
  options: LlmOptions,
  dependencies: LlmDependencies = {},
): Promise<LlmResult> {
  const env = dependencies.env ?? ((name) => Deno.env.get(name));
  const fetcher = dependencies.fetcher ?? fetch;
  const now = dependencies.now ?? Date.now;
  const started = now();
  let config: LlmConfig;
  try {
    config = resolveLlmConfig(env);
  } catch {
    throw new LlmCallError(
      "unavailable",
      0,
      now() - started,
      "llm_config_invalid",
      ["llm_config_invalid"],
    );
  }
  const route = resolveRoute(options.task, config.format, config.model, env);
  let lastModel = config.model;
  let attempts = 0;
  const failureReasons: string[] = [];
  const tokenRetries =
    config.format === "anthropic" && options.task === "converse" ? 1 : 0;

  modelLoop: for (
    let modelIndex = 0;
    modelIndex < route.models.length;
    modelIndex += 1
  ) {
    const model = route.models[modelIndex];
    lastModel = model;
    for (
      let tokenAttempt = 0;
      tokenAttempt <= tokenRetries;
      tokenAttempt += 1
    ) {
      attempts += 1;
      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        dependencies.timeoutMs ?? route.timeoutMs,
      );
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
        const maxTokens = tokenAttempt === 0
          ? route.maxTokens
          : Math.max(route.maxTokens * 4, 2048);
        const body = anthropic
          ? {
            model,
            max_tokens: maxTokens,
            system: options.system,
            messages: [{ role: "user", content: options.user }],
          }
          : {
            model,
            max_tokens: maxTokens,
            temperature: route.temperature,
            messages: [{ role: "system", content: options.system }, {
              role: "user",
              content: options.user,
            }],
            response_format: options.json ? { type: "json_object" } : undefined,
          };
        const response = await fetcher(
          normalizeEndpoint(config.format, config.baseUrl),
          {
            method: "POST",
            headers,
            body: JSON.stringify(body),
            signal: controller.signal,
          },
        );
        if (!response.ok) {
          const reason = `http_${response.status}`;
          failureReasons.push(reason);
          if (
            shouldFallbackStatus(response.status) &&
            modelIndex < route.models.length - 1
          ) continue modelLoop;
          throw new LlmCallError(
            model,
            attempts,
            now() - started,
            "upstream_rejected",
            [...failureReasons],
          );
        }
        let providerResponse: unknown;
        try {
          providerResponse = await response.json();
        } catch {
          failureReasons.push("invalid_response");
          if (modelIndex < route.models.length - 1) continue modelLoop;
          throw new LlmCallError(
            model,
            attempts,
            now() - started,
            "upstream_invalid_response",
            [...failureReasons],
          );
        }
        const hitTokenLimit = anthropic && options.task === "converse" &&
          stoppedAtTokenLimit(providerResponse);
        const content = responseText(providerResponse, config.format);
        if (content === null) {
          if (hitTokenLimit && tokenAttempt < tokenRetries) {
            failureReasons.push("max_tokens");
            continue;
          }
          failureReasons.push(
            hitTokenLimit ? "max_tokens" : "invalid_response",
          );
          if (modelIndex < route.models.length - 1) continue modelLoop;
          throw new LlmCallError(
            model,
            attempts,
            now() - started,
            "upstream_invalid_response",
            [...failureReasons],
          );
        }
        const jsonText = extractJsonObject(content);
        if (jsonText === null) {
          if (hitTokenLimit && tokenAttempt < tokenRetries) {
            failureReasons.push("max_tokens");
            continue;
          }
          failureReasons.push(hitTokenLimit ? "max_tokens" : "invalid_json");
          if (modelIndex < route.models.length - 1) continue modelLoop;
          throw new LlmCallError(
            model,
            attempts,
            now() - started,
            "upstream_invalid_json",
            [...failureReasons],
          );
        }
        let data: unknown;
        try {
          data = JSON.parse(jsonText);
        } catch {
          if (hitTokenLimit && tokenAttempt < tokenRetries) {
            failureReasons.push("max_tokens");
            continue;
          }
          failureReasons.push(hitTokenLimit ? "max_tokens" : "invalid_json");
          if (modelIndex < route.models.length - 1) continue modelLoop;
          throw new LlmCallError(
            model,
            attempts,
            now() - started,
            "upstream_invalid_json",
            [...failureReasons],
          );
        }
        const normalizedData = isInteractiveTask(options.task)
          ? normalizeAiResult(options.task, data)
          : data;
        if (normalizedData === null) {
          if (hitTokenLimit && tokenAttempt < tokenRetries) {
            failureReasons.push("max_tokens");
            continue;
          }
          failureReasons.push(hitTokenLimit ? "max_tokens" : "invalid_shape");
          if (modelIndex < route.models.length - 1) continue modelLoop;
          throw new LlmCallError(
            model,
            attempts,
            now() - started,
            "upstream_invalid_shape",
            [...failureReasons],
          );
        }
        return {
          data: normalizedData,
          model,
          attempts,
          ms: now() - started,
          failureReasons: [...failureReasons],
        };
      } catch (error) {
        if (error instanceof LlmCallError) throw error;
        const reason = controller.signal.aborted ? "timeout" : "network_error";
        failureReasons.push(reason);
        if (modelIndex < route.models.length - 1) continue modelLoop;
        throw new LlmCallError(
          model,
          attempts,
          now() - started,
          controller.signal.aborted
            ? "upstream_timeout"
            : "upstream_network_error",
          [...failureReasons],
        );
      } finally {
        clearTimeout(timeout);
      }
    }
  }
  throw new LlmCallError(
    lastModel,
    attempts,
    now() - started,
    "upstream_failed",
    [...failureReasons],
  );
}

function isInteractiveTask(task: RouteTask): task is AiTask {
  return task === "ask" || task === "grade" || task === "converse";
}
