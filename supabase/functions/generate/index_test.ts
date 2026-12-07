import { assertEquals } from "../_shared/test_utils.ts";
import { parseGenerateRequest, handleGenerate } from "./index.ts";

const validRequest = {
  lang: "ja",
  uiLang: "zh",
  themeNo: 6,
  topic: "咖啡",
  genre: "any",
  knownLemmas: ["飲む"],
};

Deno.test("generation request validation is strict and bounded", () => {
  assertEquals(parseGenerateRequest(validRequest)?.themeNo, 6);
  assertEquals(parseGenerateRequest({ ...validRequest, extra: true }), null);
  assertEquals(parseGenerateRequest({ ...validRequest, themeNo: 0 }), null);
  assertEquals(parseGenerateRequest({ ...validRequest, topic: " " }), null);
  assertEquals(parseGenerateRequest({
    ...validRequest,
    knownLemmas: Array(801).fill("飲む"),
  }), null);
  assertEquals(parseGenerateRequest({
    ...validRequest,
    seriesSummary: "x".repeat(501),
  }), null);
});

Deno.test("missing analyzer configuration returns 503 before quota reservation", async () => {
  let serviceCreated = false;
  const env: Record<string, string> = {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_ANON_KEY: "anon",
    SUPABASE_SERVICE_ROLE_KEY: "service",
  };
  const response = await handleGenerate(
    new Request("https://edge.example/generate", {
      method: "POST",
      headers: {
        authorization: "Bearer valid-token",
        "content-type": "application/json",
      },
      body: JSON.stringify(validRequest),
    }),
    {
      env: (name) => env[name],
      authenticate: async () => ({ id: "user-id", accessToken: "valid-token" }),
      createService: () => {
        serviceCreated = true;
        throw new Error("must not reserve quota");
      },
      fetcher: fetch,
      run: async () => {
        throw new Error("pipeline should not run");
      },
      now: Date.now,
    },
  );

  assertEquals(response.status, 503);
  assertEquals(await response.json(), { error: "analyzer_unavailable" });
  assertEquals(serviceCreated, false);
});
