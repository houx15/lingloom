import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  askSystem,
  type ConversationContext,
  converseSystem,
  gradeSystem,
  type GrammarContext,
  type LangCode,
  learnerInput,
  type UiLang,
} from "../_shared/prompts.ts";
import { callLLM, LlmCallError } from "../_shared/llm.ts";
import { type AiTask, isAiResult } from "../_shared/contracts.ts";

type HistoryTurn = { role: "learner" | "assistant"; text: string };
type Json = string | number | boolean | null | {
  [key: string]: Json | undefined;
} | Json[];
type AiDatabase = {
  public: {
    Tables: {
      events: {
        Row: {
          id: number;
          user_id: string;
          name: string;
          props: Json;
          at: string;
        };
        Insert: {
          id?: number;
          user_id: string;
          name: string;
          props: Json;
          at?: string;
        };
        Update: {
          id?: number;
          user_id?: string;
          name?: string;
          props?: Json;
          at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
type GrammarRequestContext = GrammarContext & {
  targetRequired?: boolean;
  task?: string;
};
type AiRequest = {
  task: AiTask;
  lang: LangCode;
  uiLang: UiLang;
  context: GrammarRequestContext | ConversationContext;
  input: string;
  history?: HistoryTurn[];
};

const PAGE_ORIGIN = Deno.env.get("PAGES_ORIGIN") ?? "https://houx15.github.io";
const TASKS = ["ask", "grade", "converse"];
const LANGS = ["ja", "es", "fr"];
const UI_LANGS = ["zh", "en"];
const WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_CALLS_PER_DAY = 300;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function exactKeys(
  value: Record<string, unknown>,
  required: string[],
  optional: string[] = [],
) {
  const keys = Object.keys(value);
  return required.every((key) => Object.hasOwn(value, key)) &&
    keys.every((key) => required.includes(key) || optional.includes(key));
}

function isShortString(
  value: unknown,
  max: number,
  allowEmpty = false,
): value is string {
  return typeof value === "string" && value.length <= max &&
    (allowEmpty || value.trim().length > 0);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 100 &&
    value.every((item) => isShortString(item, 2000));
}

function validContext(
  task: AiTask,
  value: unknown,
): value is GrammarRequestContext | ConversationContext {
  if (!isObject(value)) return false;
  if (task === "converse") {
    return exactKeys(value, [
      "scenario",
      "role",
      "allowedPoints",
      "knownWords",
    ]) &&
      isShortString(value.scenario, 2000) &&
      isShortString(value.role, 2000) &&
      isStringArray(value.allowedPoints) &&
      isStringArray(value.knownWords);
  }
  return exactKeys(value, [
    "pointId",
    "title",
    "explanation",
    "examples",
    "allowedPoints",
  ], task === "grade" ? ["targetRequired", "task"] : []) &&
    isShortString(value.pointId, 2000) &&
    isShortString(value.title, 2000) &&
    isShortString(value.explanation, 2000) &&
    isStringArray(value.examples) &&
    isStringArray(value.allowedPoints) &&
    (task !== "grade" || value.targetRequired === undefined ||
      typeof value.targetRequired === "boolean") &&
    (task !== "grade" || value.task === undefined ||
      isShortString(value.task, 500));
}

function validHistory(value: unknown): value is HistoryTurn[] {
  return Array.isArray(value) && value.length <= 12 &&
    value.every((turn) =>
      isObject(turn) &&
      exactKeys(turn, ["role", "text"]) &&
      (turn.role === "learner" || turn.role === "assistant") &&
      isShortString(turn.text, 500)
    );
}

function parseRequest(value: unknown): AiRequest | null {
  if (
    !isObject(value) ||
    !exactKeys(value, ["task", "lang", "uiLang", "context", "input"], [
      "history",
    ])
  ) return null;
  if (
    !TASKS.includes(String(value.task)) ||
    !LANGS.includes(String(value.lang)) ||
    !UI_LANGS.includes(String(value.uiLang))
  ) return null;
  const task = value.task as AiTask;
  if (!isShortString(value.input, 500) || !validContext(task, value.context)) {
    return null;
  }
  if (task === "converse") {
    if (value.history !== undefined && !validHistory(value.history)) {
      return null;
    }
  } else if (value.history !== undefined) {
    return null;
  }
  return {
    task,
    lang: value.lang as LangCode,
    uiLang: value.uiLang as UiLang,
    context: value.context as AiRequest["context"],
    input: value.input,
    ...(value.history === undefined
      ? {}
      : { history: value.history as HistoryTurn[] }),
  };
}

function isAllowedOrigin(origin: string): boolean {
  if (origin === PAGE_ORIGIN) return true;
  try {
    const url = new URL(origin);
    return (url.protocol === "http:" || url.protocol === "https:") &&
      ["localhost", "127.0.0.1", "[::1]", "::1"].includes(url.hostname);
  } catch {
    return false;
  }
}

function corsHeaders(origin: string | null) {
  const headers = new Headers({
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers":
      "authorization, apikey, x-client-info, content-type",
    "access-control-max-age": "86400",
    "content-type": "application/json; charset=utf-8",
    "vary": "Origin",
  });
  if (origin && isAllowedOrigin(origin)) {
    headers.set("access-control-allow-origin", origin);
  }
  return headers;
}

function jsonResponse(body: unknown, status: number, headers: Headers) {
  return new Response(JSON.stringify(body), { status, headers });
}

async function reserveAiCall(
  service: SupabaseClient<AiDatabase>,
  userId: string,
  task: string,
  lang: string,
) {
  const { data, error } = await service.from("events").insert({
    user_id: userId,
    name: "ai_call",
    props: { task, lang, status: "pending" },
  }).select("id").single();
  if (error || !data) return null;
  return data.id;
}

async function updateAiCall(
  service: SupabaseClient<AiDatabase>,
  id: number,
  props: Json,
  name = "ai_call",
) {
  const { error } = await service.from("events").update({ name, props }).eq(
    "id",
    id,
  );
  if (error) throw new Error("event_update_failed");
}

async function rejectAiCall(
  service: SupabaseClient<AiDatabase>,
  id: number,
  props: Json,
) {
  try {
    await updateAiCall(service, id, props, "ai_rejected");
  } catch {
    const { error } = await service.from("events").delete().eq("id", id);
    if (error) throw new Error("event_reject_failed");
  }
}

function buildSystem(request: AiRequest) {
  if (request.task === "ask") {
    return askSystem(
      request.lang,
      request.uiLang,
      request.context as GrammarContext,
    );
  }
  if (request.task === "grade") {
    const context = request.context as GrammarContext & {
      targetRequired?: boolean;
      task?: string;
    };
    return gradeSystem(
      request.lang,
      request.uiLang,
      context,
      context.targetRequired ?? true,
      context.task,
    );
  }
  return converseSystem(
    request.lang,
    request.uiLang,
    request.context as ConversationContext,
  );
}

function buildUserMessage(request: AiRequest) {
  if (request.task !== "converse") return learnerInput(request.input);
  const turns = (request.history ?? []).map((turn) =>
    `${turn.role === "learner" ? "Learner" : "You"}: ${turn.text}`
  );
  turns.push(`Learner: ${request.input}`);
  return learnerInput(turns.join("\n"));
}

async function handleRequest(request: Request): Promise<Response> {
  const origin = request.headers.get("origin");
  const headers = corsHeaders(origin);
  if (origin && !isAllowedOrigin(origin)) {
    return jsonResponse({ error: "origin_not_allowed" }, 403, headers);
  }
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405, headers);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return jsonResponse({ error: "service_unavailable" }, 502, headers);
  }

  const authorization = request.headers.get("authorization") ?? "";
  const bearer = authorization.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!bearer) return jsonResponse({ error: "unauthorized" }, 401, headers);

  const anon = createClient<AiDatabase>(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await anon.auth.getUser(bearer);
  if (authError || !authData.user) {
    return jsonResponse({ error: "unauthorized" }, 401, headers);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonResponse({ error: "invalid_request" }, 400, headers);
  }
  const body = parseRequest(rawBody);
  if (!body) return jsonResponse({ error: "invalid_request" }, 400, headers);

  const service = createClient<AiDatabase>(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const reservationId = await reserveAiCall(
    service,
    authData.user.id,
    body.task,
    body.lang,
  );
  if (reservationId === null) {
    return jsonResponse({ error: "event_log_failed" }, 502, headers);
  }
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const { count, error: countError } = await service
    .from("events")
    .select("id", { count: "exact", head: true })
    .eq("user_id", authData.user.id)
    .eq("name", "ai_call")
    .gte("at", since);
  if (countError) {
    await rejectAiCall(service, reservationId, {
      task: body.task,
      lang: body.lang,
      status: "rejected",
      failure_reasons: ["rate_limit_unavailable"],
    }).catch(() => undefined);
    return jsonResponse({ error: "rate_limit_unavailable" }, 502, headers);
  }
  if ((count ?? 0) > MAX_CALLS_PER_DAY) {
    try {
      await rejectAiCall(service, reservationId, {
        task: body.task,
        lang: body.lang,
        status: "rejected",
        failure_reasons: ["rate_limited"],
      });
    } catch {
      return jsonResponse({ error: "rate_limit_unavailable" }, 502, headers);
    }
    return jsonResponse({ error: "rate_limited" }, 429, headers);
  }

  try {
    const result = await callLLM({
      task: body.task,
      system: buildSystem(body),
      user: buildUserMessage(body),
      json: true,
    });
    if (!isAiResult(body.task, result.data)) {
      throw new Error("upstream_invalid_shape");
    }
    await updateAiCall(service, reservationId, {
      task: body.task,
      lang: body.lang,
      status: "completed",
      model: result.model,
      attempts: result.attempts,
      ms: result.ms,
      ok: true,
      failure_reasons: result.failureReasons,
    });
    return jsonResponse(
      {
        data: result.data,
        model: result.model,
        attempts: result.attempts,
        ms: result.ms,
      },
      200,
      headers,
    );
  } catch (error) {
    const failure = error instanceof LlmCallError ? error : null;
    await updateAiCall(service, reservationId, {
      task: body.task,
      lang: body.lang,
      status: "failed",
      model: failure?.model ?? "unavailable",
      attempts: failure?.attempts ?? 0,
      ms: failure?.ms ?? 0,
      ok: false,
      failure_reasons: failure?.failureReasons ??
        (error instanceof Error && error.message === "upstream_invalid_shape"
          ? ["upstream_invalid_shape"]
          : ["upstream_failed"]),
    }).catch(() => undefined);
    return jsonResponse({ error: "upstream_unavailable" }, 502, headers);
  }
}

const port = Number(Deno.env.get("PORT") ?? "8000");
Deno.serve(
  { port },
  (request) =>
    handleRequest(request).catch(() =>
      jsonResponse(
        { error: "service_unavailable" },
        502,
        corsHeaders(request.headers.get("origin")),
      )
    ),
);
