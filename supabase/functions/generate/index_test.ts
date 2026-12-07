import { assertEquals } from "../_shared/test_utils.ts";
import { generatedTextContent, parseGenerateRequest, handleGenerate } from "./index.ts";
import type { PipelineResult } from "../_shared/pipeline.ts";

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
    knownLemmas: ["café", "l’été", "one two three", "four five six seven", "bad/lemma", "x".repeat(41), 3],
  })?.knownLemmas, ["café", "l’été", "one two three"]);
  assertEquals(parseGenerateRequest({
    ...validRequest,
    knownLemmas: Array(801).fill("飲む"),
  }), null);
  assertEquals(parseGenerateRequest({
    ...validRequest,
    seriesSummary: "x".repeat(501),
  }), null);
});

Deno.test("saved generated text content contains its reconstructable fields", () => {
  const payload = generatedTextContent({
    id: "generated",
    lang: "ja",
    themeNo: 6,
    topic: "coffee",
    genre: "any",
    title: "コーヒー",
    stage: 2,
    fallback: false,
    sentences: [],
    words: {},
    exercises: [],
    report: { round: 0, checks: [], naturalness: 5, violations: [] },
  } as NonNullable<PipelineResult["text"]>);
  assertEquals(payload, { title: "コーヒー", words: {}, exercises: [], stage: 2 });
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

type EventRow = {
  id: number;
  user_id: string;
  name: string;
  props: unknown;
  at: string;
};

class FakeEventService {
  events: EventRow[] = [];
  countQueries: Array<{ names: string[]; matchedNames: string[]; count: number }> = [];
  private nextId = 1;

  seed(name: string) {
    this.insert({ user_id: "user-id", name, props: {} });
  }

  insert(value: { user_id?: string; name?: string; props?: unknown }) {
    const row: EventRow = {
      id: this.nextId++,
      user_id: value.user_id ?? "user-id",
      name: value.name ?? "gen_reserved",
      props: value.props ?? {},
      at: new Date().toISOString(),
    };
    this.events.push(row);
    return row;
  }

  update(id: number | undefined, value: Partial<EventRow>) {
    const row = this.events.find((event) => event.id === id);
    if (row) Object.assign(row, value);
  }

  remove(id: number | undefined) {
    this.events = this.events.filter((event) => event.id !== id);
  }

  from(table: string) {
    if (table !== "events") throw new Error(`unexpected table ${table}`);
    return new FakeEventQuery(this);
  }
}

type QueryResult = { count: number | null; error: null };

class FakeEventQuery {
  private action: "count" | "insert" | "update" | "delete" = "count";
  private inserted?: EventRow;
  private updateValue: Partial<EventRow> = {};
  private id?: number;
  private userId?: string;
  private names: string[] = [];
  private since?: string;

  constructor(private service: FakeEventService) {}

  select(_columns: string, options?: Record<string, unknown>) {
    if (this.action !== "insert" && this.action !== "update") this.action = "count";
    if (options?.count) this.action = "count";
    return this;
  }

  insert(value: { user_id?: string; name?: string; props?: unknown }) {
    this.action = "insert";
    this.inserted = this.service.insert(value);
    return this;
  }

  update(value: Partial<EventRow>) {
    this.action = "update";
    this.updateValue = value;
    return this;
  }

  delete() {
    this.action = "delete";
    return this;
  }

  eq(column: string, value: string | number) {
    if (column === "id" && typeof value === "number") this.id = value;
    if (column === "user_id" && typeof value === "string") this.userId = value;
    return this;
  }

  in(column: string, values: string[]) {
    if (column === "name") this.names = values;
    return this;
  }

  gte(column: string, value: string) {
    if (column === "at") this.since = value;
    return this;
  }

  single() {
    return Promise.resolve({
      data: this.inserted ? { id: this.inserted.id } : null,
      error: null,
    });
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }

  private execute(): QueryResult {
    if (this.action === "update") {
      this.service.update(this.id, this.updateValue);
      return { count: null, error: null };
    }
    if (this.action === "delete") {
      this.service.remove(this.id);
      return { count: null, error: null };
    }
    const matched = this.service.events.filter((event) =>
      (!this.userId || event.user_id === this.userId) &&
      this.names.includes(event.name) &&
      (!this.since || event.at >= this.since)
    );
    this.service.countQueries.push({
      names: [...this.names],
      matchedNames: matched.map((event) => event.name),
      count: matched.length,
    });
    return { count: matched.length, error: null };
  }
}

function quotaDependencies(
  service: FakeEventService,
  run: () => Promise<PipelineResult>,
) {
  return {
    env: (name: string) => ({
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "service",
      ANALYZER_URL: "http://localhost:8765",
    } as Record<string, string>)[name],
    authenticate: async () => ({ id: "user-id", accessToken: "valid-token" }),
    createService: () => service as never,
    fetcher: fetch,
    run: async () => await run(),
    now: Date.now,
  };
}

function request(signal?: AbortSignal) {
  return new Request("https://edge.example/generate", {
    method: "POST",
    headers: {
      authorization: "Bearer valid-token",
      "content-type": "application/json",
    },
    body: JSON.stringify(validRequest),
    signal,
  });
}

Deno.test("over-limit rejections are excluded from the next quota count", async () => {
  const service = new FakeEventService();
  for (let i = 0; i < 20; i += 1) service.seed("gen_done");
  let pipelineCalls = 0;
  const dependencies = quotaDependencies(service, async () => {
    pipelineCalls += 1;
    return { status: "failed", report: { round: 0, checks: [], naturalness: 0, violations: [] } };
  });

  const first = await handleGenerate(request(), dependencies);
  assertEquals(first.status, 429);
  assertEquals(service.events.filter((event) => event.name === "gen_rejected").length, 1);

  const second = await handleGenerate(request(), dependencies);
  assertEquals(second.status, 429);
  assertEquals(service.countQueries[1].names, ["gen_reserved", "gen_done", "gen_failed"]);
  assertEquals(service.countQueries[1].count, 21);
  assertEquals(service.countQueries[1].matchedNames.includes("gen_rejected"), false);
  assertEquals(pipelineCalls, 0);
});

Deno.test("failed pipeline runs count toward the generation quota", async () => {
  const service = new FakeEventService();
  for (let i = 0; i < 19; i += 1) service.seed("gen_done");
  let pipelineCalls = 0;
  const dependencies = quotaDependencies(service, async () => {
    pipelineCalls += 1;
    return { status: "failed", report: { round: 0, checks: [], naturalness: 0, violations: [] } };
  });

  const first = await handleGenerate(request(), dependencies);
  assertEquals(first.status, 200);
  await first.text();
  assertEquals(service.events.filter((event) => event.name === "gen_failed").length, 1);

  const second = await handleGenerate(request(), dependencies);
  assertEquals(second.status, 429);
  assertEquals(service.countQueries[1].names, ["gen_reserved", "gen_done", "gen_failed"]);
  assertEquals(service.countQueries[1].count, 21);
  assertEquals(service.countQueries[1].matchedNames.includes("gen_failed"), true);
  assertEquals(pipelineCalls, 1);
});

Deno.test("aborted generation records failure and skips saving", async () => {
  const service = new FakeEventService();
  const controller = new AbortController();
  let saveCalls = 0;
  const report = { round: 0, checks: [], naturalness: 5, violations: [] };
  const text = {
    id: "generated",
    lang: "ja",
    themeNo: 6,
    topic: "coffee",
    genre: "any",
    title: "コーヒー",
    stage: 1,
    fallback: false,
    sentences: [],
    words: {},
    exercises: [],
    report,
  };
  const dependencies = {
    ...quotaDependencies(service, async () => {
      controller.abort();
      return { status: "ok", text, report } as unknown as PipelineResult;
    }),
    save: async () => {
      saveCalls += 1;
      return { saved: true };
    },
  };
  const response = await handleGenerate(request(controller.signal), dependencies);
  await response.text();
  assertEquals(saveCalls, 0);
  assertEquals(service.events.filter((event) => event.name === "gen_failed").length, 1);
  assertEquals(
    (service.events.find((event) => event.name === "gen_failed")?.props as { failure_codes: string[] }).failure_codes,
    ["client_aborted"],
  );
});
