// A loopback stand-in for the Supabase endpoints the app uses: GoTrue (auth) and PostgREST (rest),
// plus the `generate` function. Behaviour can be scripted from a test through /__control so the
// browser walks the real UI against failures the cloud could really produce.
import http from "node:http";
import { randomUUID } from "node:crypto";

const TABLES = ["profiles", "user_languages", "user_words", "user_cards", "user_mnemonics", "custom_words", "texts", "daily_activity", "review_logs"];
const KEYS = {
  profiles: ["user_id"],
  user_languages: ["language"],
  user_words: ["language", "word_id"],
  user_mnemonics: ["language", "word_id"],
  user_cards: ["language", "word_id", "card_type"],
  custom_words: ["id"],
  texts: ["id"],
  daily_activity: ["date", "language"],
  review_logs: [],
};

const sameKey = (row, other, columns) => columns.every((column) => row[column] === other[column]);
const uuid = (seed) => `${seed.repeat(8)}-${seed.repeat(4)}-4${seed.repeat(3)}-8${seed.repeat(3)}-${seed.repeat(12)}`;

/** Parses `a=eq.1&b=in.(x,y)&saved_at=not.is.null` into filters; `null` marks a "not null" test. */
export function parseFilters(search) {
  const filters = [];
  for (const [column, raw] of new URLSearchParams(search)) {
    if (["select", "on_conflict"].includes(column)) continue;
    const [operator, ...rest] = raw.split(".");
    const value = rest.join(".");
    if (operator === "eq") filters.push({ column, kind: "eq", value });
    else if (operator === "in") filters.push({ column, kind: "in", value: value.replace(/^\(|\)$/g, "").split(",") });
    else if (raw === "not.is.null") filters.push({ column, kind: "notNull" });
    else if (raw === "is.null") filters.push({ column, kind: "isNull" });
  }
  return filters;
}

export function startDouble({ port = 4390, host = "127.0.0.1" } = {}) {
  const state = {
    users: new Map(),
    tables: Object.fromEntries(TABLES.map((table) => [table, []])),
    log: [],
    fail: [],
    nonce: "246810",
    requireNonce: false,
    reauthFail: false,
    generate: { mode: "unavailable", delayMs: 0, calls: 0, topics: [] },
    // Rules that make a request by label ("GET profiles", "POST user_cards") answer with a status or
    // park until released, like a slow or failing cloud. `times` omitted means until released/cleared.
    holds: [],
  };
  let counter = 0;

  /** Applies a hold rule to a request. Returns true when the request was answered or parked. */
  const parkOrFail = (label, response, resume) => {
    const rule = state.holds.find((entry) => entry.label === label && entry.times !== 0);
    if (!rule) return false;
    if (rule.times !== undefined) rule.times -= 1;
    if (rule.mode === "fail") {
      json(response, rule.status ?? 500, { code: "XX000", message: "scripted failure", details: null, hint: null });
      return true;
    }
    rule.waiters.push({ response, resume });
    return true;
  };

  const json = (response, status, body) => {
    response.writeHead(status, { "content-type": "application/json; charset=utf-8", ...cors() });
    response.end(body === undefined ? "" : JSON.stringify(body));
  };
  const cors = () => ({
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
    "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, prefer, accept, x-supabase-api-version, x-supabase-client-platform, x-supabase-client-version, x-supabase-client-runtime",
    "access-control-expose-headers": "content-range, preference-applied",
    "access-control-max-age": "86400",
  });
  const bearer = (request) => (request.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  const userFor = (request) => {
    const token = bearer(request);
    for (const user of state.users.values()) if (user.token === token) return user;
    return null;
  };
  const sessionFor = (user) => ({
    access_token: user.token,
    token_type: "bearer",
    expires_in: 31_536_000,
    expires_at: Math.floor(Date.now() / 1000) + 31_536_000,
    refresh_token: `rt-${++counter}`,
    user: publicUser(user),
  });
  const publicUser = (user) => ({
    id: user.id,
    aud: "authenticated",
    role: "authenticated",
    email: user.email,
    email_confirmed_at: "2026-12-01T00:00:00Z",
    phone: "",
    user_metadata: {},
    app_metadata: { provider: "email", providers: ["email"] },
    identities: [],
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  });
  const authError = (response, status, code, description) =>
    json(response, status, { code, error_code: code === "invalid_credentials" ? "invalid_credentials" : undefined, error_description: description, msg: description, message: description });

  const rowsOf = (table, user) => state.tables[table].filter((row) => row.user_id === user.id);
  const matches = (row, filters) => filters.every((filter) =>
    filter.kind === "eq" ? (Array.isArray(row[filter.column]) ? "{" + row[filter.column].join(",") + "}" : String(row[filter.column])) === filter.value
      : filter.kind === "in" ? filter.value.includes(String(row[filter.column]))
        : filter.kind === "notNull" ? row[filter.column] !== null && row[filter.column] !== undefined
          : row[filter.column] === null || row[filter.column] === undefined);
  const scriptedFailure = (label) => {
    const index = state.fail.findIndex((entry) => entry.label === label && entry.times > 0);
    if (index < 0) return false;
    state.fail[index].times -= 1;
    if (state.fail[index].times === 0) state.fail.splice(index, 1);
    return true;
  };

  const handleRest = (request, response, table, query, resumed = false) => {
    const user = userFor(request);
    if (!user) return json(response, 401, { message: "JWT expired" });
    if (!TABLES.includes(table)) return json(response, 404, { message: `relation "${table}" does not exist` });
    const method = { GET: "GET", POST: "POST", PATCH: "PATCH", DELETE: "DELETE" }[request.method];
    if (!resumed) state.log.push({ kind: "rest", method, table, at: Date.now() });
    if (parkOrFail(`${method} ${table}`, response, () => handleRest(request, response, table, query, true))) return;
    if (scriptedFailure(`${method} ${table}`)) return json(response, 500, { code: "XX000", message: "scripted failure", details: null, hint: null });
    const filters = parseFilters(query);
    const objectWanted = (request.headers.accept ?? "").includes("application/vnd.pgrst.object+json");
    let rows = rowsOf(table, user).filter((row) => matches(row, filters));

    if (method === "GET") {
      const params = new URLSearchParams(query);
      const offset = Number(params.get("offset") ?? 0);
      rows = rows.slice(offset, offset + Number(params.get("limit") ?? 1000));
      if (objectWanted) {
        if (rows.length > 1) return json(response, 406, { code: "406", message: "JSON object requested, multiple rows returned" });
        return json(response, 200, rows[0] ?? null);
      }
      response.writeHead(200, { "content-type": "application/json; charset=utf-8", "content-range": `0-${Math.max(0, rows.length - 1)}/*`, ...cors() });
      return response.end(JSON.stringify(rows));
    }

    let body = [];
    try { body = JSON.parse(request.body || "[]"); } catch { return json(response, 400, { code: "22P02", message: "invalid input" }); }
    if (!Array.isArray(body)) body = [body];
    const prefer = request.headers.prefer ?? "";
    const representation = prefer.includes("return=representation") || objectWanted;

    if (method === "POST") {
      const upsert = prefer.includes("resolution=merge-duplicates");
      const result = [];
      if (table === "review_logs") {
        const inserted = [];
        for (const row of body) {
          if (prefer.includes("resolution=ignore-duplicates") && row.client_event_id &&
              state.tables.review_logs.some((r) => r.user_id === user.id && r.client_event_id === row.client_event_id)) continue;
          const full = { reviewed_at: new Date().toISOString(), ...row, user_id: user.id, id: ++counter };
          state.tables.review_logs.push(full);
          inserted.push(full);
        }
        return json(response, 201, objectWanted ? inserted[0] : representation ? inserted : undefined);
      }
      for (const row of body) {
        const full = { ...row, user_id: row.user_id ?? user.id };
        if (table === "user_cards" && !full.id) full.id = randomUUID();
        if (["user_cards", "user_words"].includes(table)) full.updated_at = new Date(Date.now() + ++counter).toISOString();
        const key = KEYS[table];
        const index = state.tables[table].findIndex((existing) => existing.user_id === user.id && sameKey(existing, full, key));
        if (index >= 0 && upsert) {
          if (table === "profiles") state.tables[table][index] = { ...state.tables[table][index], ...full };
          else state.tables[table][index] = { ...state.tables[table][index], ...full, updated_at: new Date().toISOString() };
        } else if (index >= 0 && prefer.includes("resolution=ignore-duplicates")) {
          continue; // ON CONFLICT DO NOTHING returns no row
        } else state.tables[table].push(full);
        result.push(state.tables[table].find((existing) => existing.user_id === user.id && sameKey(existing, full, key)));
      }
      if (objectWanted) return json(response, 201, result[0]);
      return representation ? json(response, 201, result) : json(response, 201);
    }
    if (method === "PATCH") {
      if (["user_cards", "user_words"].includes(table)) body[0].updated_at = new Date(Date.now() + ++counter).toISOString();
      const result = rows.map((row) => ({ ...row, ...body[0] }));
      state.tables[table] = state.tables[table].map((row) => (row.user_id === user.id && matches(row, filters) ? { ...row, ...body[0] } : row));
      return representation ? json(response, 200, result) : json(response, 204);
    }
    if (method === "DELETE") {
      state.tables[table] = state.tables[table].filter((row) => !(row.user_id === user.id && matches(row, filters)));
      return representation ? json(response, 200, rows) : json(response, 200, []);
    }
    return json(response, 405, { message: "method not allowed" });
  };

  const handleAuth = (request, response, path, query, resumed = false) => {
    const grant = new URLSearchParams(query).get("grant_type");
    const label = `${request.method} ${path}${grant ? `?${grant}` : ""}`;
    if (!resumed) state.log.push({ kind: "auth", method: request.method, path, at: Date.now() });
    if (parkOrFail(label, response, () => handleAuth(request, response, path, query, true))) return;
    if (scriptedFailure(label)) return json(response, 500, { message: "scripted failure" });
    if (request.method === "POST" && path === "/token" && grant === "password") {
      let credentials = {};
      try { credentials = JSON.parse(request.body || "{}"); } catch { /* handled below */ }
      const user = [...state.users.values()].find((item) => item.email === credentials.email);
      if (!user || user.password !== credentials.password) return authError(response, 400, "invalid_credentials", "Invalid login credentials");
      return json(response, 200, sessionFor(user));
    }
    if (request.method === "POST" && path === "/token" && grant === "refresh_token") {
      const user = [...state.users.values()].find((item) => item.refresh === request.headers.authorization?.replace(/^Bearer\s+/i, "") || item.token === bearer(request));
      if (!user) return authError(response, 400, "refresh_token_not_found", "Invalid Refresh Token: Already Used");
      const session = sessionFor(user);
      user.refresh = session.refresh_token;
      return json(response, 200, session);
    }
    const user = userFor(request);
    if (request.method === "GET" && path === "/user") return user ? json(response, 200, publicUser(user)) : authError(response, 401, "bad_jwt", "invalid JWT: user claim is missing");
    if (request.method === "PUT" && path === "/user") {
      if (!user) return authError(response, 401, "bad_jwt", "invalid JWT: user claim is missing");
      let attributes = {};
      try { attributes = JSON.parse(request.body || "{}"); } catch { /* handled below */ }
      if (attributes.password) {
        if (state.requireNonce && !attributes.nonce) {
          return json(response, 422, { code: 422, error_code: "reauthentication_needed", error_description: "User needs to be reauthenticated to update password", msg: "User needs to be reauthenticated to update password" });
        }
        if (attributes.nonce && attributes.nonce !== state.nonce) {
          return json(response, 400, { code: 400, error_code: "reauthentication_not_valid", error_description: "Reauthentication failed. Verify the code and try again.", msg: "Reauthentication failed. Verify the code and try again." });
        }
        user.password = attributes.password;
      }
      return json(response, 200, publicUser(user));
    }
    if (request.method === "GET" && path === "/reauthenticate") {
      if (!user) return authError(response, 401, "bad_jwt", "invalid JWT: user claim is missing");
      if (state.reauthFail) return authError(response, 500, "unexpected_failure", "Email provider not enabled");
      state.log.push({ kind: "reauthenticate", at: Date.now() });
      return json(response, 200, {});
    }
    if (request.method === "POST" && path === "/logout") return json(response, 204);
    if (request.method === "GET" && path === "/settings") return json(response, 200, { external: { email: true } });
    return json(response, 404, { message: "not found" });
  };

  const handleGenerate = async (request, response) => {
    let input = {};
    try { input = JSON.parse(request.body || "{}"); } catch { /* ignore */ }
    state.generate.calls += 1;
    state.generate.topics.push(input.topic);
    state.log.push({ kind: "generate", at: Date.now() });
    await new Promise((resolve) => setTimeout(resolve, state.generate.delayMs));
    if (state.generate.mode === "unavailable") return json(response, 503, { error: "analyzer_unavailable" });
    const id = uuid("a".repeat(1)).replace(/^(.{8})/, `gen${Date.now() % 100000}`.padEnd(8, "0"));
    const text = {
      id, lang: input.lang ?? "ja", themeNo: input.themeNo ?? 6, topic: input.topic ?? "", genre: "diary", title: "生成的文本", stage: 1, fallback: false,
      sentences: [{ tokens: [{ s: "私は" }, { s: "公園" }, { s: "へ" }, { s: "行きます" }, { s: "。", p: true }], tr: { zh: "我去公园。", en: "I go to the park." } }],
      words: {}, exercises: [], report: { round: 1, checks: [], naturalness: 4.5, violations: [] }, saved: true,
    };
    response.writeHead(200, { "content-type": "application/x-ndjson", ...cors() });
    response.end(`${JSON.stringify({ type: "progress", step: "write", state: "done" })}\n${JSON.stringify({ type: "result", status: "ok", text, report: text.report })}\n`);
  };

  const handleControl = (request, response, path) => {
    let input = {};
    try { input = JSON.parse(request.body || "{}"); } catch { /* ignore */ }
    const ok = (body) => json(response, 200, body ?? { ok: true });
    if (path === "/__control/user") {
      const user = { id: input.id ?? randomUUID(), email: input.email, password: input.password ?? "password-123", token: `token-${++counter}` };
      user.refresh = `rt-${++counter}`;
      state.users.set(user.email, user);
      const profile = {
        user_id: user.id, display_name: input.displayName ?? "", ui_language: "zh", onboarded: input.onboarded ?? false, active_language: "ja", pinned_language: null,
        anchor_minutes: 10, sessions_per_day: 1, silent_default: false, auto_adjust: true, reminder: false, reminder_time: "20:30", timezone: "Asia/Shanghai",
        furigana: "all", show_stress: true, show_silent: true, show_gender: true, font_scale: 1, recent_topics: [], tips_seen: {}, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
      };
      state.tables.profiles = state.tables.profiles.filter((row) => row.user_id !== user.id);
      state.tables.profiles.push(profile);
      return ok(user);
    }
    if (path === "/__control/rows") {
      const user = [...state.users.values()].find((item) => item.email === input.email);
      // Replaces this user's rows in the table and leaves everyone else's alone.
      state.tables[input.table] = [...state.tables[input.table].filter((row) => row.user_id !== user.id), ...input.rows.map((row) => ({ ...row, user_id: user.id }))];
      return ok();
    }
    if (path === "/__control/fail") {
      for (const label of input.labels ?? [input.label]) state.fail.push({ label, times: input.times ?? 1 });
      return ok(state.fail);
    }
    if (path === "/__control/clear-fail") { state.fail = []; return ok(); }
    if (path === "/__control/hold") {
      for (const label of input.labels ?? [input.label]) state.holds.push({ label, mode: input.mode ?? "hold", status: input.status, times: input.times, waiters: [] });
      return ok(state.holds.map((rule) => rule.label));
    }
    if (path === "/__control/release") {
      const labels = input.labels ?? state.holds.map((rule) => rule.label);
      const released = state.holds.filter((rule) => labels.includes(rule.label));
      state.holds = state.holds.filter((rule) => !labels.includes(rule.label));
      for (const rule of released) for (const waiter of rule.waiters.splice(0)) waiter.resume();
      return ok(labels);
    }
    if (path === "/__control/pending") return ok(state.holds.flatMap((rule) => rule.waiters.map(() => rule.label)));
    if (path === "/__control/reauth") { state.requireNonce = Boolean(input.requireNonce); state.reauthFail = Boolean(input.fail); if (input.nonce) state.nonce = input.nonce; return ok(); }
    if (path === "/__control/generate") { Object.assign(state.generate, input); return ok(); }
    if (path === "/__control/log") return ok(state.log);
    if (path === "/__control/reset-log") { state.log = []; return ok(); }
    if (path === "/__control/db") {
      const user = [...state.users.values()].find((item) => item.email === input.email);
      return ok(Object.fromEntries(TABLES.map((table) => [table, state.tables[table].filter((row) => row.user_id === user.id)])));
    }
    return json(response, 404, { message: "unknown control endpoint" });
  };

  const server = http.createServer((request, response) => {
    let chunks = "";
    request.on("data", (chunk) => { chunks += chunk; });
    request.on("end", () => {
      request.body = chunks;
      const url = new URL(request.url, `http://${host}:${port}`);
      if (request.method === "OPTIONS") {
        const asked = request.headers["access-control-request-headers"];
        response.writeHead(204, asked ? { ...cors(), "access-control-allow-headers": asked } : cors());
        return response.end();
      }
      const [, prefix, ...rest] = url.pathname.split("/");
      if (url.pathname.startsWith("/__control")) return handleControl(request, response, url.pathname);
      if (prefix === "rest" && rest[0] === "v1") return handleRest(request, response, rest.slice(1).join("/"), url.search);
      if (prefix === "auth" && rest[0] === "v1") return handleAuth(request, response, `/${rest.slice(1).join("/")}`, url.search);
      if (prefix === "functions" && rest[0] === "v1" && rest[1] === "generate" && request.method === "POST") return void handleGenerate(request, response);
      response.writeHead(404, { "content-type": "application/json", ...cors() });
      response.end(JSON.stringify({ message: `no route for ${request.method} ${url.pathname}` }));
    });
  });

  return new Promise((resolve) => {
    server.listen(port, host, () => {
      resolve({
        url: `http://${host}:${port}`,
        state,
        close: () => new Promise((done) => server.close(done)),
        control: async (path, body) => {
          const reply = await fetch(`http://${host}:${port}${path}`, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
          const text = await reply.text();
          return text ? JSON.parse(text) : null;
        },
      });
    });
  });
}
