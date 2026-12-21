import { assert, assertEquals } from "./test_utils.ts";
import {
  callLLM,
  LlmCallError,
  normalizeEndpoint,
  parseLlmConfigValue,
  resolveLlmConfig,
} from "./llm.ts";

const validAsk = { answer: "回答", examples: [{ s: "例文", tr: "Example" }] };
const key = "k".repeat(32);
const baseEnvValues: Record<string, string> = {
  LLM_API_KEY: key,
  LLM_FORMAT: "anthropic",
  LLM_BASE_URL: "https://llm.example.test",
  LLM_MODEL: "default-model",
};
const envFor = (overrides: Record<string, string> = {}) => {
  const values = { ...baseEnvValues, ...overrides };
  return (name: string) => values[name];
};
const anthropicResponse = (value: unknown, status = 200) =>
  new Response(
    JSON.stringify({
      content: [{
        type: "text",
        text: typeof value === "string" ? value : JSON.stringify(value),
      }],
    }),
    { status },
  );
const askOptions = {
  task: "ask" as const,
  system: "system",
  user: "user",
  json: true as const,
};

Deno.test("normalizes root, /v1, and full endpoints for both formats", () => {
  assertEquals(
    normalizeEndpoint("anthropic", "https://llm.example.test"),
    "https://llm.example.test/v1/messages",
  );
  assertEquals(
    normalizeEndpoint("anthropic", "https://llm.example.test/v1"),
    "https://llm.example.test/v1/messages",
  );
  assertEquals(
    normalizeEndpoint("anthropic", "https://llm.example.test/v1/"),
    "https://llm.example.test/v1/messages",
  );
  assertEquals(
    normalizeEndpoint("anthropic", "https://llm.example.test/v1/messages"),
    "https://llm.example.test/v1/messages",
  );
  assertEquals(
    normalizeEndpoint("openai", "https://llm.example.test"),
    "https://llm.example.test/chat/completions",
  );
  assertEquals(
    normalizeEndpoint("openai", "https://llm.example.test/v1"),
    "https://llm.example.test/v1/chat/completions",
  );
  assertEquals(
    normalizeEndpoint("openai", "https://llm.example.test/v1/"),
    "https://llm.example.test/v1/chat/completions",
  );
  assertEquals(
    normalizeEndpoint("openai", "https://llm.example.test/v1/chat/completions"),
    "https://llm.example.test/v1/chat/completions",
  );
});

Deno.test("parses LLM_CONFIG with whitespace or comma separators", () => {
  assertEquals(
    parseLlmConfigValue("anthropic https://llm.example.test model-a"),
    {
      format: "anthropic",
      baseUrl: "https://llm.example.test",
      model: "model-a",
    },
  );
  assertEquals(
    parseLlmConfigValue("openai,https://llm.example.test/v1,model-b"),
    {
      format: "openai",
      baseUrl: "https://llm.example.test/v1",
      model: "model-b",
    },
  );
  assertEquals(
    parseLlmConfigValue("unknown https://llm.example.test model"),
    null,
  );
});

Deno.test("pipeline tasks return parsed JSON without interactive-task normalization", async () => {
  const safety = {
    ok: true,
    category: "none",
    topic_clean: "coffee",
  };
  const result = await callLLM({
    task: "safety",
    system: "system",
    user: "user",
    json: true,
  }, {
    env: envFor(),
    fetcher: async () => anthropicResponse(safety),
  });

  assertEquals(result.data, safety);
});

Deno.test("resolves legacy LLM_CONFIG when split values are absent", () => {
  const env = envFor({
    LLM_FORMAT: "",
    LLM_BASE_URL: "",
    LLM_MODEL: "",
    LLM_CONFIG: "openai,https://llm.example.test/v1,model-c",
  });
  const config = resolveLlmConfig(env);
  assertEquals({
    format: config.format,
    baseUrl: config.baseUrl,
    model: config.model,
  }, {
    format: "openai",
    baseUrl: "https://llm.example.test/v1",
    model: "model-c",
  });
});

Deno.test("requires HTTPS except for local provider endpoints", () => {
  for (
    const baseUrl of [
      "https://llm.example.test",
      "http://localhost:54321",
      "http://127.0.0.1:54321",
    ]
  ) {
    assertEquals(
      resolveLlmConfig(envFor({ LLM_BASE_URL: baseUrl })).baseUrl,
      baseUrl,
    );
  }
  for (
    const baseUrl of [
      "http://llm.example.test",
      "http://attacker.localhost:54321",
      "ftp://llm.example.test",
    ]
  ) {
    let rejected = false;
    try {
      resolveLlmConfig(envFor({ LLM_BASE_URL: baseUrl }));
    } catch (error) {
      rejected = error instanceof Error && error.name === "LlmConfigError";
    }
    assert(rejected, `expected ${baseUrl} to be rejected`);
  }
});

const expectLlmError = async (
  run: () => Promise<unknown>,
  code: string,
  failureReasons: string[],
) => {
  try {
    await run();
    throw new Error("expected callLLM to reject");
  } catch (error) {
    assert(error instanceof LlmCallError, `expected LlmCallError, got ${error}`);
    assertEquals(error.code, code);
    assertEquals(error.model, "default-model");
    assertEquals(error.failureReasons, failureReasons);
  }
};

Deno.test("fails on 529 after a single attempt: only the configured model is ever called", async () => {
  let calls = 0;
  await expectLlmError(
    () => callLLM(askOptions, {
      env: envFor(),
      fetcher: async () => {
        calls += 1;
        return new Response("", { status: 529 });
      },
    }),
    "upstream_rejected",
    ["http_529"],
  );
  assertEquals(calls, 1);
});

Deno.test("fails after a single timed-out attempt", async () => {
  let calls = 0;
  await expectLlmError(
    () => callLLM(askOptions, {
      env: envFor(),
      timeoutMs: 1,
      fetcher: async (_input, init) => {
        calls += 1;
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Timed out", "AbortError")),
            { once: true },
          );
        });
      },
    }),
    "upstream_timeout",
    ["timeout"],
  );
  assertEquals(calls, 1);
});

Deno.test("fails after invalid JSON or schema without another attempt", async () => {
  for (const [first, code, reason] of [
    ["{", "upstream_invalid_json", "invalid_json"],
    [{ unexpected: true }, "upstream_invalid_shape", "invalid_shape"],
  ] as const) {
    let calls = 0;
    await expectLlmError(
      () => callLLM(askOptions, {
        env: envFor(),
        fetcher: async () => {
          calls += 1;
          return anthropicResponse(first);
        },
      }),
      code,
      [reason],
    );
    assertEquals(calls, 1);
  }
});

Deno.test("extracts fenced JSON and JSON wrapped in prose", async () => {
  const text = JSON.stringify(validAsk);
  for (
    const wrapped of [
      `\`\`\`json\n${text}\n\`\`\``,
      `Here is the result:\n${text}\nI hope this helps.`,
    ]
  ) {
    const result = await callLLM(askOptions, {
      env: envFor(),
      fetcher: async () => anthropicResponse(wrapped),
    });
    assertEquals(result.data, validAsk);
  }
});

Deno.test("drops unknown fields from valid model responses", async () => {
  const result = await callLLM(askOptions, {
    env: envFor(),
    fetcher: async () =>
      anthropicResponse({
        answer: "回答",
        examples: [{ s: "例文", tr: "Example", extra: "ignored" }],
        extra: "ignored",
      }),
  });
  assertEquals(result.data, validAsk);
});

Deno.test("normalizes missing conversation feedback to null", async () => {
  const result = await callLLM({
    task: "converse",
    system: "system",
    user: "user",
    json: true,
  }, {
    env: envFor(),
    fetcher: async () =>
      anthropicResponse({
        reply: "こんにちは。",
        translation: "你好。",
      }),
  });
  assertEquals(result.data, {
    reply: "こんにちは。",
    translation: "你好。",
    feedback: null,
  });
});

Deno.test("retries a truncated Anthropic converse response with a larger token budget", async () => {
  const requests: { model: string; maxTokens: number }[] = [];
  let calls = 0;
  const result = await callLLM({
    task: "converse",
    system: "system",
    user: "user",
    json: true,
  }, {
    env: envFor(),
    fetcher: async (_input, init) => {
      calls += 1;
      const body = JSON.parse(String(init?.body));
      requests.push({ model: body.model, maxTokens: body.max_tokens });
      return calls === 1
        ? new Response(
          JSON.stringify({
            stop_reason: "max_tokens",
            content: [{ type: "thinking", thinking: "..." }],
          }),
          { status: 200 },
        )
        : anthropicResponse({
          reply: "いいですね。",
          translation: "真不错。",
          feedback: {
            corrected: "私は学生です。",
            explanation: "句子表达正确。",
          },
        });
    },
  });
  assertEquals(result.attempts, 2);
  assertEquals(result.failureReasons, ["max_tokens"]);
  assertEquals(requests, [
    { model: "default-model", maxTokens: 2000 },
    { model: "default-model", maxTokens: 8000 },
  ]);
});

Deno.test("recovers a single missing outer brace when model text ends after an object", async () => {
  const result = await callLLM({
    task: "converse",
    system: "system",
    user: "user",
    json: true,
  }, {
    env: envFor(),
    fetcher: async () =>
      anthropicResponse(
        '{"reply":"こんにちは。","translation":"你好。","feedback":{"corrected":"私は学生です。","explanation":"这里用は标出主题。"}',
      ),
  });
  assertEquals(result.data, {
    reply: "こんにちは。",
    translation: "你好。",
    feedback: {
      corrected: "私は学生です。",
      explanation: "这里用は标出主题。",
    },
  });
});

Deno.test("records the failure reason of the attempt on LlmCallError", async () => {
  let calls = 0;
  await expectLlmError(
    () => callLLM(askOptions, {
      env: envFor(),
      fetcher: async () => {
        calls += 1;
        return anthropicResponse("not JSON");
      },
    }),
    "upstream_invalid_json",
    ["invalid_json"],
  );
  assertEquals(calls, 1);
});

Deno.test("does not fall through on HTTP 400", async () => {
  let calls = 0;
  try {
    await callLLM(askOptions, {
      env: envFor(),
      fetcher: async () => {
        calls += 1;
        return new Response(
          JSON.stringify({
            error: { message: "temperature is deprecated for this model" },
          }),
          { status: 400 },
        );
      },
    });
    throw new Error("expected callLLM to reject");
  } catch (error) {
    assert(error instanceof LlmCallError);
    assertEquals(error.code, "upstream_rejected");
    assertEquals(error.attempts, 1);
    assertEquals(error.failureReasons, ["http_400"]);
  }
  assertEquals(calls, 1);
});

Deno.test("omits temperature from Anthropic requests", async () => {
  let request: { init: RequestInit } | undefined;
  await callLLM(askOptions, {
    env: envFor(),
    fetcher: async (_input, init) => {
      request = { init: init ?? {} };
      return anthropicResponse(validAsk);
    },
  });
  assert(request !== undefined);
  const body = JSON.parse(String(request.init.body));
  assertEquals(Object.hasOwn(body, "temperature"), false);
});

Deno.test("uses OpenAI-compatible headers, the configured model and JSON response format", async () => {
  let request: { url: string; init: RequestInit } | undefined;
  await callLLM(askOptions, {
    env: envFor({
      LLM_FORMAT: "openai",
      LLM_BASE_URL: "https://llm.example.test/v1/chat/completions",
      LLM_MODEL: "open-model",
      LLM_MODEL_ASK: "override-model",
    }),
    fetcher: async (input, init) => {
      request = { url: String(input), init: init ?? {} };
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(validAsk) } }],
        }),
        { status: 200 },
      );
    },
  });
  assert(request !== undefined);
  assertEquals(request.url, "https://llm.example.test/v1/chat/completions");
  assertEquals(
    (request.init.headers as Record<string, string>).authorization,
    `Bearer ${key}`,
  );
  const body = JSON.parse(String(request.init.body));
  assertEquals(body.model, "open-model");
  assertEquals(body.temperature, 0.3);
  assertEquals(body.response_format, { type: "json_object" });
  assertEquals(body.messages.map((message: { role: string }) => message.role), [
    "system",
    "user",
  ]);
});
