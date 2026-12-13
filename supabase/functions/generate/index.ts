import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  authenticateUser,
  corsHeaders,
  isAllowedOrigin,
  jsonResponse,
  rejectEvent,
  reserveEvent,
  updateEvent,
  type AuthenticatedUser,
  type GatewayDatabase,
} from "../_shared/gateway.ts";
import { callLLM, isAllowedUrl } from "../_shared/llm.ts";
import {
  runPipeline,
  type AnalyzerResponse,
  type CatalogPoint,
  type GenRequest,
  type ProgressEvent,
} from "../_shared/pipeline.ts";

const LANGS = ["ja", "es", "fr"];
const UI_LANGS = ["zh", "en"];
const GENRES = ["story", "dialog", "diary", "intro", "any"];
const MAX_PER_DAY = 20;
const WINDOW_MS = 24 * 60 * 60 * 1000;
const THEME_MAX = { ja: 28, es: 24, fr: 24 };
const KNOWN_LEMMA_PATTERN = /^[\p{L}\p{M}\p{N}'’ -]{1,40}$/u;
const encoder = new TextEncoder();

type GenerateDependencies = {
  env: (name: string) => string | undefined;
  authenticate: typeof authenticateUser;
  createService: (url: string, key: string) => SupabaseClient<GatewayDatabase>;
  fetcher: typeof fetch;
  run: typeof runPipeline;
  save?: typeof saveGeneratedText;
  now: () => number;
};

const defaultDependencies: GenerateDependencies = {
  env: (name) => Deno.env.get(name),
  authenticate: authenticateUser,
  createService: (url, key) => createClient<GatewayDatabase>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }),
  fetcher: fetch,
  run: runPipeline,
  save: saveGeneratedText,
  now: Date.now,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function exactKeys(
  value: Record<string, unknown>,
  required: string[],
  optional: string[] = [],
): boolean {
  const keys = Object.keys(value);
  return required.every((key) => Object.hasOwn(value, key)) &&
    keys.every((key) => required.includes(key) || optional.includes(key));
}

export function parseGenerateRequest(value: unknown): GenRequest | null {
  if (!isRecord(value) || !exactKeys(value, [
    "lang",
    "uiLang",
    "themeNo",
    "topic",
    "genre",
    "knownLemmas",
  ], ["seriesSummary"])) return null;
  if (!LANGS.includes(String(value.lang)) ||
    !UI_LANGS.includes(String(value.uiLang)) ||
    !GENRES.includes(String(value.genre)) ||
    typeof value.themeNo !== "number" || !Number.isInteger(value.themeNo) ||
    value.themeNo < 1 ||
    value.themeNo > THEME_MAX[value.lang as keyof typeof THEME_MAX] ||
    typeof value.topic !== "string" || !value.topic.trim() ||
    value.topic.length > 50 ||
    !Array.isArray(value.knownLemmas) || value.knownLemmas.length > 800 ||
    (value.seriesSummary !== undefined &&
      (typeof value.seriesSummary !== "string" ||
        value.seriesSummary.length > 500))) return null;
  return {
    lang: value.lang as GenRequest["lang"],
    uiLang: value.uiLang as GenRequest["uiLang"],
    themeNo: value.themeNo,
    topic: value.topic,
    genre: value.genre as GenRequest["genre"],
    knownLemmas: value.knownLemmas.filter((lemma): lemma is string =>
      typeof lemma === "string" &&
      KNOWN_LEMMA_PATTERN.test(lemma) &&
      lemma.trim().length > 0 &&
      lemma.split(" ").filter(Boolean).length <= 3
    ),
    ...(value.seriesSummary === undefined
      ? {}
      : { seriesSummary: value.seriesSummary as string }),
  };
}

function failureResponse(
  code: string,
  status: number,
  headers: Headers,
): Response {
  return jsonResponse({ error: code }, status, headers);
}

function ndjsonResponse(
  origin: string | null,
  start: (
    send: (value: unknown) => void,
    close: () => void,
  ) => Promise<void>,
): Response {
  const headers = corsHeaders(origin);
  headers.set("content-type", "application/x-ndjson");
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (value: unknown) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
      };
      void start(send, () => controller.close()).catch(() => {
        send({ type: "error", code: "generation_failed" });
        controller.close();
      });
    },
  });
  return new Response(stream, { status: 200, headers });
}

async function analyzerFetch<T>(
  url: string,
  token: string | undefined,
  fetcher: typeof fetch,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetcher(`${url.replace(/\/+$/, "")}${path}`, {
      ...init,
      headers: {
        ...(init?.headers ?? {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error("analyzer_unavailable");
    return await response.json() as T;
  } finally {
    clearTimeout(timeout);
  }
}

function analyzerDependencies(
  url: string,
  token: string | undefined,
  fetcher: typeof fetch,
) {
  return {
    analyze: (lang: GenRequest["lang"], sentences: string[]) =>
      analyzerFetch<AnalyzerResponse>(url, token, fetcher, "/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lang, sentences }),
      }),
    catalog: async (lang: GenRequest["lang"]) => {
      const result = await analyzerFetch<{ points: CatalogPoint[] }>(
        url,
        token,
        fetcher,
        `/catalog?lang=${lang}`,
      );
      return result.points;
    },
  };
}

async function saveGeneratedText(
  supabaseUrl: string,
  anonKey: string,
  user: AuthenticatedUser,
  text: NonNullable<Awaited<ReturnType<typeof runPipeline>>["text"]>,
  status: "ok" | "fallback",
): Promise<{ id?: string; saved: boolean }> {
  const userClient = createClient<GatewayDatabase>(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${user.accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await userClient.from("texts").insert({
    user_id: user.id,
    language: text.lang,
    theme_no: text.themeNo,
    topic: text.topic,
    genre: text.genre,
    stage: text.stage,
    content: generatedTextContent(text),
    check_report: text.report,
    fallback_flag: status === "fallback",
    new_word_count: Object.keys(text.words).length,
  }).select("id").single();
  if (error || !data) return { saved: false };
  const id = data.id;
  const sentenceRows = text.sentences.map((sentence, idx) => ({
    text_id: id,
    idx,
    original: sentence.tokens.reduce((output, token, tokenIndex) => {
      const previous = sentence.tokens[tokenIndex - 1];
      const noSpace = text.lang === "ja" || token.p === true ||
        previous?.join === true;
      return `${output}${output && !noSpace ? " " : ""}${token.s}`;
    }, ""),
    translation: sentence.tr,
    tokens: JSON.parse(JSON.stringify(sentence.tokens)),
  }));
  const { error: sentenceError } = await userClient.from("text_sentences").insert(
    sentenceRows,
  );
  const wordRows = Object.keys(text.words).map((wordId) => ({
    text_id: id,
    word_id: wordId,
  }));
  const { error: wordError } = wordRows.length
    ? await userClient.from("text_new_word_snapshot").insert(wordRows)
    : { error: null };
  if (sentenceError || wordError) {
    await userClient.from("texts").delete().eq("id", id);
    return { saved: false };
  }
  return { id, saved: true };
}

export function generatedTextContent(
  text: NonNullable<Awaited<ReturnType<typeof runPipeline>>["text"]>,
) {
  return {
    title: text.title,
    words: text.words,
    exercises: text.exercises,
    stage: text.stage,
  };
}

export async function handleGenerate(
  request: Request,
  dependencies: GenerateDependencies = defaultDependencies,
): Promise<Response> {
  const origin = request.headers.get("origin");
  const headers = corsHeaders(origin);
  if (origin && !isAllowedOrigin(origin)) {
    return failureResponse("origin_not_allowed", 403, headers);
  }
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") {
    return failureResponse("method_not_allowed", 405, headers);
  }
  const supabaseUrl = dependencies.env("SUPABASE_URL");
  const anonKey = dependencies.env("SUPABASE_ANON_KEY");
  const serviceKey = dependencies.env("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return failureResponse("service_unavailable", 502, headers);
  }
  const user = await dependencies.authenticate(
    supabaseUrl,
    anonKey,
    request.headers.get("authorization") ?? "",
  );
  if (!user) return failureResponse("unauthorized", 401, headers);
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return failureResponse("invalid_request", 400, headers);
  }
  const body = parseGenerateRequest(rawBody);
  if (!body) return failureResponse("invalid_request", 400, headers);

  const analyzerUrl = dependencies.env("ANALYZER_URL");
  if (!analyzerUrl || !isAllowedUrl(analyzerUrl)) {
    return failureResponse("analyzer_unavailable", 503, headers);
  }
  const service = dependencies.createService(supabaseUrl, serviceKey);
  const reservationId = await reserveEvent(service, user.id, "gen_reserved", {
    lang: body.lang,
    themeNo: body.themeNo,
    status: "pending",
  });
  if (reservationId === null) {
    return failureResponse("event_log_failed", 502, headers);
  }
  const since = new Date(dependencies.now() - WINDOW_MS).toISOString();
  const { count, error: countError } = await service.from("events")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .in("name", ["gen_reserved", "gen_done", "gen_failed"])
    .gte("at", since);
  if (countError) {
    await rejectEvent(service, reservationId, "gen_rejected", {
      lang: body.lang,
      themeNo: body.themeNo,
      status: "rejected",
      failure_codes: ["rate_limit_unavailable"],
    }).catch(() => undefined);
    return failureResponse("rate_limit_unavailable", 502, headers);
  }
  if ((count ?? 0) > MAX_PER_DAY) {
    try {
      await rejectEvent(service, reservationId, "gen_rejected", {
        lang: body.lang,
        themeNo: body.themeNo,
        status: "rejected",
        failure_codes: ["rate_limited"],
      });
    } catch {
      return failureResponse("rate_limit_unavailable", 502, headers);
    }
    return failureResponse("rate_limited", 429, headers);
  }

  const analyzer = analyzerDependencies(
    analyzerUrl,
    dependencies.env("ANALYZER_TOKEN"),
    dependencies.fetcher,
  );
  return ndjsonResponse(origin, async (send, close) => {
    const startedAt = dependencies.now();
    const pipelineDeps = {
      ...analyzer,
      llm: async (
        task: "safety" | "generate" | "review" | "repair" | "exercise",
        system: string,
        userMessage: string,
      ) => (await callLLM({
        task,
        system,
        user: userMessage,
        json: true,
      })).data,
      now: dependencies.now,
      emit: (event: ProgressEvent) => send({ type: "progress", ...event }),
      signal: request.signal,
    };
    try {
      const result = await dependencies.run(body, pipelineDeps);
      if (request.signal.aborted) {
        result.status = "failed";
        result.text = undefined;
        result.report.failureCodes = [
          ...(result.report.failureCodes ?? []),
          "client_aborted",
        ];
      }
      if (result.text && (result.status === "ok" || result.status === "fallback")) {
        send({ type: "progress", step: "save", state: "start" });
        const saved: { id?: string; saved: boolean } = await (dependencies.save ?? saveGeneratedText)(
          supabaseUrl,
          anonKey,
          user,
          result.text,
          result.status,
        ).catch(() => ({ saved: false }));
        result.text.saved = saved.saved;
        if (saved.id) result.text.id = saved.id;
        if (!saved.saved) {
          result.report.failureCodes = [
            ...(result.report.failureCodes ?? []),
            "save_failed",
          ];
          result.text.report = result.report;
        }
        send({ type: "progress", step: "save", state: "done" });
      }
      const rounds = result.report.rounds
        ? Math.max(0, result.report.rounds.length - 1)
        : result.report.round;
      const failureCodes = result.report.failureCodes ?? [];
      await updateEvent(
        service,
        reservationId,
        result.status === "ok" || result.status === "fallback"
          ? "gen_done"
          : "gen_failed",
        {
          lang: body.lang,
          themeNo: body.themeNo,
          status: result.status,
          rounds,
          ms: dependencies.now() - startedAt,
          failure_codes: failureCodes,
        },
      ).catch(() => undefined);
      send({ type: "result", ...result });
    } catch {
      await updateEvent(service, reservationId, "gen_failed", {
        lang: body.lang,
        themeNo: body.themeNo,
        status: "failed",
        rounds: 0,
        ms: dependencies.now() - startedAt,
        failure_codes: ["generation_failed"],
      }).catch(() => undefined);
      send({ type: "error", code: "generation_failed" });
    } finally {
      close();
    }
  });
}

if (import.meta.main) {
  Deno.serve(
    { port: Number(Deno.env.get("PORT") ?? "8000") },
    (request) =>
      handleGenerate(request).catch(() =>
        jsonResponse(
          { error: "service_unavailable" },
          502,
          corsHeaders(request.headers.get("origin")),
        )
      ),
  );
}
