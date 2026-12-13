import {
  parseTtsJsonl,
  ttsCacheKey,
  validateSpeechRequest,
  transcribe,
} from "./speech.ts";
import { assert, assertEquals } from "./test_utils.ts";

async function assertRejects(
  action: () => Promise<unknown>,
  message: string,
): Promise<void> {
  try {
    await action();
  } catch (error) {
    assert(error instanceof Error && error.message === message);
    return;
  }
  throw new Error(`Expected rejection: ${message}`);
}

function wavBase64(size = 44): string {
  const wav = new Uint8Array(size);
  wav.set(new TextEncoder().encode("RIFF"), 0);
  wav.set(new TextEncoder().encode("WAVE"), 8);
  return btoa(String.fromCharCode(...wav));
}

Deno.test("TTS cache key is stable and rounds speed to 0.05", async () => {
  const one = await ttsCacheKey("ja", "こんにちは", 1);
  assertEquals(one, await ttsCacheKey("ja", "こんにちは", 1.024));
  assert(one !== await ttsCacheKey("ja", "こんにちは", 1.026));
  assertEquals(
    await ttsCacheKey("ja", "こんにちは", 0.1),
    await ttsCacheKey("ja", "こんにちは", 0.5),
  );
  assertEquals(
    await ttsCacheKey("ja", "こんにちは", 2.5),
    await ttsCacheKey("ja", "こんにちは", 2),
  );
});

Deno.test("TTS JSONL parser joins audio chunks and reads word alignment", () => {
  const chunkA = btoa("mp3");
  const chunkB = btoa("data");
  const jsonl = [
    JSON.stringify({ event: "ready" }),
    JSON.stringify({ event: "audio", audio: chunkA }),
    JSON.stringify({
      event: "alignment",
      text: "hola",
      words: [{ word: "hola", startTime: 0, endTime: 4 }],
    }),
    JSON.stringify({ event: "audio", audio: chunkB }),
    JSON.stringify({ event: "final" }),
  ].join("\n");
  const result = parseTtsJsonl(jsonl);
  assertEquals(new TextDecoder().decode(result.mp3), "mp3data");
  assertEquals(result.words, [{ word: "hola", startTime: 0, endTime: 4 }]);
});

Deno.test("TTS JSONL parser allows missing alignment", () => {
  const result = parseTtsJsonl(
    JSON.stringify({ event: "audio", audio: btoa("mp3") }),
  );
  assertEquals(new TextDecoder().decode(result.mp3), "mp3");
  assertEquals(result.words, []);
});

Deno.test("speech request validation enforces exact keys and bounds", () => {
  assert(!!validateSpeechRequest({ op: "tts", lang: "ja", text: "こんにちは" }));
  assertEquals(
    validateSpeechRequest({
      op: "tts",
      lang: "ja",
      text: "こんにちは",
      extra: true,
    }),
    null,
  );
  assertEquals(
    validateSpeechRequest({ op: "tts", lang: "ja", text: "あ".repeat(501) }),
    null,
  );
  assertEquals(
    validateSpeechRequest({ op: "tts", lang: "de", text: "Hallo" }),
    null,
  );
  assert(!!validateSpeechRequest({ op: "asr", lang: "fr", audio: wavBase64() }));
  assertEquals(
    validateSpeechRequest({
      op: "asr",
      lang: "fr",
      audio: "A".repeat(2 * 1024 * 1024),
    }),
    null,
  );
});

function response(
  body: unknown,
  status = 200,
  headers?: HeadersInit,
): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

Deno.test("ASR returns a transcript submitted immediately", async () => {
  const calls: string[] = [];
  const fetcher: typeof fetch = async (input) => {
    calls.push(String(input));
    return response({ result: { text: "喫茶店でコーヒーを飲みます。" } });
  };
  assertEquals(
    await transcribe(fetcher, "unused-test-key", "ja", wavBase64()),
    "喫茶店でコーヒーを飲みます。",
  );
  assertEquals(calls.length, 1);
});

Deno.test("ASR polls once before returning a transcript", async () => {
  let calls = 0;
  const fetcher: typeof fetch = async () => {
    calls++;
    return calls === 1
      ? response({ result: { text: "" } })
      : response({ result: { text: "Me gusta la cerámica." } });
  };
  assertEquals(
    await transcribe(fetcher, "unused-test-key", "es", wavBase64(), {
      pollIntervalMs: 0,
      timeoutMs: 100,
      sleep: () => Promise.resolve(),
    }),
    "Me gusta la cerámica.",
  );
  assertEquals(calls, 2);
});

Deno.test("ASR times out when the query remains pending", async () => {
  const fetcher: typeof fetch = async () => response({ result: { text: "" } });
  await assertRejects(
    () =>
      transcribe(fetcher, "unused-test-key", "fr", wavBase64(), {
        pollIntervalMs: 0,
        timeoutMs: 0,
        sleep: () => Promise.resolve(),
      }),
    "asr_timeout",
  );
});

Deno.test("ASR aborts a pending fetch at its deadline", async () => {
  let calls = 0;
  const fetcher: typeof fetch = (_input, init) =>
    new Promise((_resolve, reject) => {
      calls++;
      const signal = init?.signal;
      assert(signal instanceof AbortSignal);
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
    });
  const started = Date.now();
  await assertRejects(
    () =>
      transcribe(fetcher, "unused-test-key", "ja", wavBase64(), {
        timeoutMs: 50,
      }),
    "asr_timeout",
  );
  assertEquals(calls, 1);
  assert(Date.now() - started < 1_000);
});

Deno.test("ASR rejects non-200 submit and query responses", async () => {
  await assertRejects(
    () =>
      transcribe(
        async () => response({}, 500),
        "unused-test-key",
        "ja",
        wavBase64(),
      ),
    "asr_submit_failed",
  );
  let calls = 0;
  await assertRejects(
    () =>
      transcribe(
        async () => ++calls === 1 ? response({}) : response({}, 503),
        "unused-test-key",
        "ja",
        wavBase64(),
        {
          pollIntervalMs: 0,
          timeoutMs: 100,
          sleep: () => Promise.resolve(),
        },
      ),
    "asr_query_failed",
  );
});
