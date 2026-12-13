import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  normalizeSpeed,
  parseTtsJsonl,
  SPEECH_LANGUAGES,
  transcribe,
  ttsCacheKey,
  TTS_MODEL_ID,
  validateSpeechRequest,
  type SpeechLang,
} from "../_shared/speech.ts";

type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];
type SpeechDatabase = {
  public: {
    Tables: {
      events: {
        Row: { id: number; user_id: string; name: string; props: Json; at: string };
        Insert: { id?: number; user_id: string; name: string; props: Json; at?: string };
        Update: { id?: number; user_id?: string; name?: string; props?: Json; at?: string };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

const PAGE_ORIGIN = Deno.env.get("PAGES_ORIGIN") ?? "https://houx15.github.io";
const WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_PER_DAY = { tts: 500, asr: 200 } as const;
const TTS_ENDPOINT = "https://voice.cn-beijing.volces.com/api/v3/text-to-speech";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

function corsHeaders(origin: string | null): Headers {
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

function jsonResponse(body: unknown, status: number, headers: Headers): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

async function reserveEvent(
  service: SupabaseClient<SpeechDatabase>,
  userId: string,
  name: "speech_tts" | "speech_asr",
  lang: SpeechLang,
): Promise<number | null> {
  const { data, error } = await service.from("events").insert({
    user_id: userId,
    name,
    props: { lang, status: "pending" },
  }).select("id").single();
  return error || !data ? null : data.id;
}

async function updateEvent(
  service: SupabaseClient<SpeechDatabase>,
  id: number,
  props: Json,
  name?: string,
): Promise<void> {
  const { error } = await service.from("events").update({
    ...(name ? { name } : {}),
    props,
  }).eq("id", id);
  if (error) throw new Error("event_update_failed");
}

async function rejectEvent(
  service: SupabaseClient<SpeechDatabase>,
  id: number,
  props: Json,
): Promise<void> {
  try {
    await updateEvent(service, id, props, "speech_rejected");
  } catch {
    const { error } = await service.from("events").delete().eq("id", id);
    if (error) throw new Error("event_reject_failed");
  }
}

async function allowedByQuota(
  service: SupabaseClient<SpeechDatabase>,
  userId: string,
  op: "tts" | "asr",
  lang: SpeechLang,
  headers: Headers,
): Promise<{ id: number } | Response> {
  const eventName = op === "tts" ? "speech_tts" : "speech_asr";
  const id = await reserveEvent(service, userId, eventName, lang);
  if (id === null) return jsonResponse({ error: "speech_unavailable" }, 502, headers);
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const { count, error } = await service.from("events")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("name", eventName)
    .gte("at", since);
  if (error) {
    await rejectEvent(service, id, { lang, status: "rejected", reason: "quota_unavailable" })
      .catch(() => undefined);
    return jsonResponse({ error: "speech_unavailable" }, 502, headers);
  }
  if ((count ?? 0) > MAX_PER_DAY[op]) {
    try {
      await rejectEvent(service, id, { lang, status: "rejected", reason: "rate_limited" });
    } catch {
      return jsonResponse({ error: "speech_unavailable" }, 502, headers);
    }
    return jsonResponse({ error: "rate_limited" }, 429, headers);
  }
  return { id };
}

function publicAudioUrl(supabaseUrl: string, path: string): string {
  return `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/tts-cache/${path}`;
}

async function cachedWords(
  service: SupabaseClient<SpeechDatabase>,
  path: string,
): Promise<unknown[] | null> {
  const { data } = await service.storage.from("tts-cache").download(path);
  if (!data) return null;
  try {
    const value: unknown = JSON.parse(await data.text());
    if (
      isObject(value) &&
      Array.isArray(value.words) &&
      value.words.every((word) =>
        isObject(word) && typeof word.word === "string" &&
        typeof word.startTime === "number" && typeof word.endTime === "number"
      )
    ) return value.words;
  } catch {
    return null;
  }
  return null;
}

async function synthesize(
  service: SupabaseClient<SpeechDatabase>,
  supabaseUrl: string,
  apiKey: string,
  lang: SpeechLang,
  text: string,
  speed: number,
): Promise<{ url: string; words: unknown[] }> {
  const key = await ttsCacheKey(lang, text, speed);
  const jsonPath = `${key}.json`;
  const mp3Path = `${key}.mp3`;
  const priorWords = await cachedWords(service, jsonPath);
  if (priorWords) return { url: publicAudioUrl(supabaseUrl, mp3Path), words: priorWords };

  const headers = new Headers({ "X-Api-Key": apiKey, "Content-Type": "application/json" });
  const voice = SPEECH_LANGUAGES[lang];
  const response = await fetch(
    `${TTS_ENDPOINT}/${voice.voiceId}/streaming`,
    {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({
        text,
        model_id: TTS_MODEL_ID,
        language_code: voice.languageCode,
        enable_subtitle: true,
        voice_settings: { speed: normalizeSpeed(speed) },
      }),
    },
  );
  if (!response.ok) throw new Error("tts_upstream_failed");
  const { mp3, words } = parseTtsJsonl(await response.text());
  const storage = service.storage.from("tts-cache");
  const mp3Buffer = new ArrayBuffer(mp3.byteLength);
  new Uint8Array(mp3Buffer).set(mp3);
  const mp3Upload = await storage.upload(
    mp3Path,
    new Blob([mp3Buffer], { type: "audio/mpeg" }),
    { contentType: "audio/mpeg", upsert: true },
  );
  if (mp3Upload.error) throw new Error("tts_cache_write_failed");
  const jsonUpload = await storage.upload(
    jsonPath,
    new Blob([JSON.stringify({ words })], { type: "application/json" }),
    { contentType: "application/json", upsert: true },
  );
  if (jsonUpload.error) throw new Error("tts_cache_write_failed");
  return { url: publicAudioUrl(supabaseUrl, mp3Path), words };
}

async function handleRequest(request: Request): Promise<Response> {
  const origin = request.headers.get("origin");
  const headers = corsHeaders(origin);
  if (origin && !isAllowedOrigin(origin)) {
    return jsonResponse({ error: "origin_not_allowed" }, 403, headers);
  }
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405, headers);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return jsonResponse({ error: "speech_unavailable" }, 502, headers);
  }
  const authorization = request.headers.get("authorization") ?? "";
  const bearer = authorization.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!bearer) return jsonResponse({ error: "unauthorized" }, 401, headers);
  const anon = createClient(supabaseUrl, anonKey, {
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
  const body = validateSpeechRequest(rawBody);
  if (!body) return jsonResponse({ error: "invalid_request" }, 400, headers);

  const service = createClient<SpeechDatabase>(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  if (body.op === "tts") {
    let eventId: number | null = null;
    try {
      const key = await ttsCacheKey(body.lang, body.text, body.speed);
      const cached = await cachedWords(service, `${key}.json`);
      if (cached) {
        return jsonResponse({
          url: publicAudioUrl(supabaseUrl, `${key}.mp3`),
          words: cached,
        }, 200, headers);
      }
      const quota = await allowedByQuota(service, authData.user.id, "tts", body.lang, headers);
      if (quota instanceof Response) return quota;
      eventId = quota.id;
      const started = Date.now();
      const apiKey = Deno.env.get("VOLC_API_KEY");
      if (!apiKey) throw new Error("speech_key_missing");
      const result = await synthesize(
        service,
        supabaseUrl,
        apiKey,
        body.lang,
        body.text,
        body.speed,
      );
      await updateEvent(service, quota.id, {
        lang: body.lang,
        status: "completed",
        model: TTS_MODEL_ID,
        ms: Date.now() - started,
      });
      return jsonResponse(result, 200, headers);
    } catch {
      if (eventId !== null) {
        await updateEvent(service, eventId, {
          lang: body.lang,
          status: "failed",
        }).catch(() => undefined);
      }
      return jsonResponse({ error: "speech_unavailable" }, 502, headers);
    }
  }

  const quota = await allowedByQuota(service, authData.user.id, "asr", body.lang, headers);
  if (quota instanceof Response) return quota;
  const started = Date.now();
  try {
    const apiKey = Deno.env.get("VOLC_API_KEY");
    if (!apiKey) throw new Error("speech_key_missing");
    const text = await transcribe(fetch, apiKey, body.lang, body.audio);
    await updateEvent(service, quota.id, {
      lang: body.lang,
      status: "completed",
      ms: Date.now() - started,
    });
    return jsonResponse({ text }, 200, headers);
  } catch {
    await updateEvent(service, quota.id, {
      lang: body.lang,
      status: "failed",
      ms: Date.now() - started,
    }).catch(() => undefined);
    return jsonResponse({ error: "speech_unavailable" }, 502, headers);
  }
}

Deno.serve((request) =>
  handleRequest(request).catch(() =>
    jsonResponse(
      { error: "speech_unavailable" },
      502,
      corsHeaders(request.headers.get("origin")),
    )
  )
);
