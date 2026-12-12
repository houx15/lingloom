export type SpeechLang = "ja" | "es" | "fr";
export type SpeechWord = {
  word: string;
  startTime: number;
  endTime: number;
};
export type SpeechRequest =
  | { op: "tts"; lang: SpeechLang; text: string; speed: number }
  | { op: "asr"; lang: SpeechLang; audio: string };
export type TtsResult = { mp3: Uint8Array; words: SpeechWord[] };

export const TTS_MODEL_ID = "doubao-seed-tts-3.0";
export const SPEECH_LANGUAGES: Record<
  SpeechLang,
  { languageCode: string; voiceId: string }
> = {
  ja: { languageCode: "ja", voiceId: "multi_female_tuanzi_v3_uranus_bigtts" },
  es: {
    languageCode: "es-MX",
    voiceId: "multi_female_tuanzi_v3_uranus_bigtts",
  },
  fr: {
    languageCode: "fr",
    voiceId: "multi_female_tuanzi_v3_uranus_bigtts",
  },
};

const LANGS = new Set<SpeechLang>(["ja", "es", "fr"]);
const MAX_AUDIO_BYTES = 1.5 * 1024 * 1024;
const AUC_SUBMIT =
  "https://openspeech.bytedance.com/api/v3/auc/bigmodel/submit";
const AUC_QUERY = "https://openspeech.bytedance.com/api/v3/auc/bigmodel/query";

export function normalizeSpeed(speed: number): number {
  const clamped = Math.min(2, Math.max(0.5, speed));
  return Number((Math.round(clamped / 0.05) * 0.05).toFixed(2));
}

export async function ttsCacheKey(
  lang: SpeechLang,
  text: string,
  speed: number,
): Promise<string> {
  const language = SPEECH_LANGUAGES[lang];
  const payload = [
    "v1",
    TTS_MODEL_ID,
    language.voiceId,
    language.languageCode,
    normalizeSpeed(speed),
    text,
  ].join("|");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(payload),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function asBase64Bytes(value: unknown): Uint8Array | null {
  if (typeof value !== "string" || !value.length) return null;
  try {
    const decoded = atob(value);
    return Uint8Array.from(decoded, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

function audioPayload(event: Record<string, unknown>): unknown {
  const data = record(event.data);
  return event.audio_base64 ?? event.audio ?? data?.audio_base64 ??
    data?.audio ?? data?.data ?? event.data;
}

function alignmentWords(value: unknown): SpeechWord[] {
  const object = record(value);
  const alignment = record(object?.alignment);
  const words = object?.words ?? alignment?.words;
  if (!Array.isArray(words)) return [];
  return words.flatMap((item) => {
    const word = record(item);
    if (
      typeof word?.word !== "string" ||
      !word.word ||
      typeof (word.startTime ?? word.start_time) !== "number" ||
      typeof (word.endTime ?? word.end_time) !== "number"
    ) return [];
    return [{
      word: word.word,
      startTime: (word.startTime ?? word.start_time) as number,
      endTime: (word.endTime ?? word.end_time) as number,
    }];
  });
}

export function parseTtsJsonl(source: string): TtsResult {
  const chunks: Uint8Array[] = [];
  let words: SpeechWord[] = [];
  for (const line of source.split(/\r?\n/)) {
    const value = line.trim().replace(/^data:\s*/, "");
    if (!value || value === "[DONE]") continue;
    const event = record(JSON.parse(value));
    if (!event) continue;
    const type = String(event.event ?? event.type ?? "").toLowerCase();
    if (type === "audio" || event.audio !== undefined) {
      const bytes = asBase64Bytes(audioPayload(event));
      if (bytes) chunks.push(bytes);
    } else if (type === "alignment" || event.alignment !== undefined) {
      words = alignmentWords(event.data ?? event.alignment ?? event);
    }
  }
  if (!chunks.length) throw new Error("tts_audio_missing");
  const total = chunks.reduce((length, chunk) => length + chunk.length, 0);
  const mp3 = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    mp3.set(chunk, offset);
    offset += chunk.length;
  }
  return { mp3, words };
}

function isWavBase64(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    !value.length ||
    value.length % 4 !== 0 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/
      .test(value)
  ) return false;
  const estimatedSize = value.length * 3 / 4 -
    (value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0);
  if (estimatedSize > MAX_AUDIO_BYTES) return false;
  const bytes = asBase64Bytes(value);
  return !!bytes && bytes.length >= 12 &&
    new TextDecoder().decode(bytes.subarray(0, 4)) === "RIFF" &&
    new TextDecoder().decode(bytes.subarray(8, 12)) === "WAVE";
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

export function validateSpeechRequest(value: unknown): SpeechRequest | null {
  const body = record(value);
  if (!body || !LANGS.has(body.lang as SpeechLang)) return null;
  if (body.op === "tts") {
    if (!exactKeys(body, ["op", "lang", "text"], ["speed"])) return null;
    if (
      typeof body.text !== "string" ||
      [...body.text].length > 500 ||
      !body.text.trim()
    ) return null;
    if (
      body.speed !== undefined &&
      (typeof body.speed !== "number" || !Number.isFinite(body.speed))
    ) return null;
    return {
      op: "tts",
      lang: body.lang as SpeechLang,
      text: body.text,
      speed: typeof body.speed === "number" ? body.speed : 1,
    };
  }
  if (
    body.op === "asr" &&
    exactKeys(body, ["op", "lang", "audio"]) &&
    isWavBase64(body.audio)
  ) {
    return { op: "asr", lang: body.lang as SpeechLang, audio: body.audio };
  }
  return null;
}

function textFromResult(value: unknown): string {
  const object = record(value);
  if (!object) return "";
  const result = record(object.result);
  if (typeof result?.text === "string" && result.text.trim()) {
    return result.text.trim();
  }
  for (const key of ["body", "data", "result"]) {
    const text = textFromResult(object[key]);
    if (text) return text;
  }
  return "";
}

function requestHeaders(key: string, requestId: string): Headers {
  return new Headers({
    "X-Api-Key": key,
    "X-Api-Resource-Id": "volc.seedasr.auc",
    "X-Api-Request-Id": requestId,
    "X-Api-Sequence": "-1",
    "Content-Type": "application/json",
  });
}

export async function transcribe(
  fetcher: typeof fetch,
  key: string,
  lang: SpeechLang,
  wavBase64: string,
  options: {
    pollIntervalMs?: number;
    timeoutMs?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<string> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const deadline = Date.now() + timeoutMs;
  const language = lang === "ja" ? "ja-JP" : lang === "es" ? "es-MX" : "fr-FR";
  const requestId = crypto.randomUUID();
  const headers = requestHeaders(key, requestId);
  const body = {
    user: { uid: "lingloom" },
    audio: { data: wavBase64, language, format: "wav" },
    request: { model_name: "bigmodel" },
  };
  const fetchUntilDeadline = async (
    input: RequestInfo | URL,
    init: RequestInit,
  ): Promise<Response> => {
    try {
      const response = await fetcher(input, {
        ...init,
        signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
      });
      if (Date.now() >= deadline) throw new Error("asr_timeout");
      return response;
    } catch (error) {
      if (
        Date.now() >= deadline ||
        (error instanceof Error &&
          (error.name === "TimeoutError" || error.name === "AbortError" ||
            error.message === "asr_timeout"))
      ) throw new Error("asr_timeout");
      throw error;
    }
  };
  const submit = await fetchUntilDeadline(AUC_SUBMIT, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  if (!submit.ok) throw new Error("asr_submit_failed");
  const submitCode = submit.headers.get("X-Api-Status-Code");
  if (submitCode && submitCode !== "20000000") {
    throw new Error("asr_submit_failed");
  }
  const submitResult: unknown = await submit.json().catch(() => null);
  const immediateText = textFromResult(submitResult);
  if (immediateText) return immediateText;

  const intervalMs = options.pollIntervalMs ?? 500;
  const sleep = options.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  while (Date.now() < deadline) {
    await sleep(Math.min(Math.max(0, intervalMs), deadline - Date.now()));
    if (Date.now() >= deadline) break;
    const query = await fetchUntilDeadline(AUC_QUERY, {
      method: "POST",
      headers,
      body: "{}",
    });
    if (!query.ok) throw new Error("asr_query_failed");
    const code = query.headers.get("X-Api-Status-Code");
    if (code && !["20000000", "20000001"].includes(code)) {
      throw new Error("asr_query_failed");
    }
    const result: unknown = await query.json().catch(() => null);
    const transcript = textFromResult(result);
    if (transcript) return transcript;
  }
  throw new Error("asr_timeout");
}
