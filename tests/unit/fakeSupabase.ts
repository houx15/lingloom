// A PostgREST/GoTrue-shaped stand-in for the Supabase client, for tests that drive the sync engine
// without a browser. Reads come from per-user tables, writes are applied and logged, any
// "METHOD table" label in `fail` answers with an error, and any label in `held` parks the request
// until `release(label)`, like a slow network.
import type { ProfileRow, RemoteSnapshot } from "@/lib/sync";

type Row = Record<string, unknown>;
export type FakeDb = RemoteSnapshot & { review_logs: Row[] };
/** `verb` is the HTTP method the real client would send (used for fail/hold labels); `action` is what to do. */
type Op = { offset?: number; limit?: number; ignore?: boolean; verb: string; action: string; rows: Row[]; filters: { column: string; value: unknown }[] };
type Listener = (event: string, session: { user: { id: string; email?: string } } | null) => void;

const KEYS: Record<string, string[]> = {
  user_languages: ["language"],
  user_words: ["language", "word_id"],
  user_mnemonics: ["language", "word_id"],
  user_cards: ["language", "word_id", "card_type"],
  custom_words: ["id"],
  texts: ["id"],
  daily_activity: ["date", "language"],
  review_logs: [],
};

export function emptyDb(onboarded = false): FakeDb {
  return {
    profile: { user_id: "", display_name: "", ui_language: "zh", onboarded, active_language: "ja", pinned_language: null, anchor_minutes: 10, sessions_per_day: 1, silent_default: false, auto_adjust: true, reminder: false, reminder_time: "20:30", furigana: "all", show_stress: true, show_silent: true, show_gender: true, font_scale: 1, recent_topics: [], tips_seen: {} },
    langs: [], words: [], cards: [], mnemonics: [], customWords: [], texts: [], activity: [], review_logs: [],
  };
}

export function parseFilters(search: string) {
  const filters: { column: string; value: unknown }[] = [];
  for (const [column, raw] of new URLSearchParams(search)) {
    if (["select", "on_conflict"].includes(column)) continue;
    const [operator, ...rest] = raw.split(".");
    const value = rest.join(".");
    if (operator === "eq") filters.push({ column, value });
    else if (operator === "in") filters.push({ column, value: value.replace(/^\(|\)$/g, "").split(",") });
    else if (raw === "not.is.null") filters.push({ column, value: "not-null" });
  }
  return filters;
}

export function createFakeSupabase() {
  let counter = 0;
  const state = {
    dbs: new Map<string, FakeDb>(),
    log: [] as { method: string; table: string; rows: Row[]; label: string }[],
    fail: new Set<string>(),
    held: new Map<string, Array<() => void>>(),
    listeners: new Set<Listener>(),
    session: null as { user: { id: string; email?: string } } | null,
  };
  const dbFor = (userId: string): FakeDb => {
    if (!state.dbs.has(userId)) {
      const db = emptyDb();
      db.profile = { ...db.profile!, user_id: userId };
      state.dbs.set(userId, db);
    }
    return state.dbs.get(userId)!;
  };
  const tableOf = (db: FakeDb, table: string): Row[] => (db as unknown as Record<string, Row[]>)[{ profiles: "langs", user_languages: "langs", user_words: "words", user_cards: "cards", user_mnemonics: "mnemonics", custom_words: "customWords", texts: "texts", daily_activity: "activity", review_logs: "review_logs" }[table] ?? table];
  const matches = (row: Row, filters: Op["filters"]) => filters.every(({ column, value }) => {
    if (Array.isArray(row[column]) && typeof value === "string") return "{" + row[column].join(",") + "}" === value;
    if (value === "not-null") return row[column] !== null && row[column] !== undefined;
    return Array.isArray(value) ? value.includes(String(row[column])) : row[column] === value;
  });
  const sameKey = (a: Row, b: Row, columns: string[]) => columns.every((column) => a[column] === b[column]);

  const execute = async (user: { id: string }, table: string, op: Op, objectWanted: boolean) => {
    const label = `${op.verb} ${table}`;
    state.log.push({ method: op.verb, table, rows: op.rows, label });
    if (state.fail.has(label)) return { data: null, error: { message: "scripted failure" } };
    if (state.held.has(label)) await new Promise<void>((resolve) => { state.held.get(label)!.push(resolve); });
    const db = dbFor(user.id);
    const rows = tableOf(db, table);
    if (table === "profiles") {
      if (op.action === "SELECT") return { data: objectWanted ? db.profile : [db.profile], error: null };
      db.profile = { ...db.profile!, ...op.rows[0] } as ProfileRow;
      return { data: objectWanted ? db.profile : [db.profile], error: null };
    }
    if (table === "review_logs") {
      for (const row of op.rows) {
        if (op.ignore && row.client_event_id && rows.some((r) => r.client_event_id === row.client_event_id)) continue;
        rows.push({ id: ++counter, reviewed_at: new Date().toISOString(), ...row });
      }
      return { data: objectWanted ? rows.at(-1) : op.rows, error: null };
    }
    if (!KEYS[table]) return { data: null, error: { message: `relation "${table}" does not exist` } };
    const key = KEYS[table]!;
    const selected = rows.filter((row) => matches(row, op.filters));
    if (op.action === "SELECT") return { data: JSON.parse(JSON.stringify(objectWanted ? selected[0] ?? null : selected.slice(op.offset, op.limit))), error: null };
    if (op.verb === "PATCH") {
      for (const row of selected) Object.assign(row, op.rows[0], { updated_at: "write-" + ++counter });
      return { data: selected, error: null };
    }
    if (op.action === "UPSERT") {
      const result: Row[] = [];
      for (const row of op.rows) {
        const index = rows.findIndex((existing) => sameKey(existing, row, key));
        if (index >= 0 && op.ignore) continue;
        const next: Row = { ...row, user_id: user.id };
        if (index >= 0) rows[index] = { ...rows[index]!, ...next, updated_at: new Date().toISOString() };
        else rows.push({ ...next, created_at: next.created_at ?? new Date().toISOString(), updated_at: new Date().toISOString() });
        result.push(rows.find((existing) => sameKey(existing, row, key))!);
      }
      return { data: objectWanted ? { ...result[0], id: `card-${++counter}` } : result, error: null };
    }
    if (op.action === "DELETE") {
      const kept = rows.filter((row) => !matches(row, op.filters));
      const removed = rows.filter((row) => matches(row, op.filters));
      tableOf(db, table).splice(0, rows.length, ...kept);
      return { data: removed, error: null };
    }
    return { data: null, error: { message: "method not allowed" } };
  };

  const client = {
    from(table: string) {
      const op: Op = { verb: "", action: "", rows: [], filters: [] };
      const q: Record<string, unknown> = {
        upsert: (rows: unknown, options?: { ignoreDuplicates?: boolean }) => { op.ignore = options?.ignoreDuplicates; op.verb = "POST"; op.action = "UPSERT"; op.rows = Array.isArray(rows) ? rows as Row[] : [rows as Row]; return q; },
        insert: (rows: unknown) => { op.verb = "POST"; op.action = "UPSERT"; op.rows = Array.isArray(rows) ? rows as Row[] : [rows as Row]; return q; },
        update: (row: unknown) => { op.verb = "PATCH"; op.action = "UPSERT"; op.rows = [row as Row]; return q; },
        delete: () => { op.verb = "DELETE"; op.action = "DELETE"; return q; },
        eq: (column: string, value: unknown) => { op.filters.push({ column, value }); return q; },
        in: (column: string, value: unknown[]) => { op.filters.push({ column, value }); return q; },
        not: (column: string, _operator: string, value: unknown) => { op.filters.push({ column, value: value === null ? "not-null" : value }); return q; },
        is: (column: string, value: unknown) => { op.filters.push({ column, value }); return q; },
        range: (offset: number, end: number) => { op.offset = offset; op.limit = end + 1; return q; },
        order: () => q,
      };
      const user = () => state.session?.user ?? { id: "anonymous" };
      const run = () => execute(user(), table, op, false);
      const runOne = () => execute(user(), table, op, true);
      q.select = () => { if (!op.verb) { op.verb = "GET"; op.action = "SELECT"; } return q; };
      q.maybeSingle = async () => runOne();
      q.single = async () => runOne();
      q.then = (onFulfilled: (value: unknown) => unknown, onRejected: (value: unknown) => unknown) => run().then(onFulfilled, onRejected);
      return q;
    },
    auth: {
      getSession: async () => ({ data: { session: state.session ? { user: state.session.user, access_token: "token", refresh_token: "refresh" } : null }, error: null }),
      onAuthStateChange: (callback: Listener) => {
        state.listeners.add(callback);
        // Capture the initial session at subscription. A later sign-in must
        // not be re-emitted as a second, delayed INITIAL_SESSION.
        const initial = state.session;
        queueMicrotask(() => { if (state.listeners.has(callback)) callback("INITIAL_SESSION", initial); });
        return { data: { subscription: { unsubscribe: () => state.listeners.delete(callback) } } };
      },
    },
  };

  const emit = (event: string) => { for (const listener of [...state.listeners]) listener(event, state.session); };
  return {
    state,
    client: client as unknown as typeof import("@/lib/supabase").supabase,
    db: (userId: string) => dbFor(userId),
    writes: (table?: string) => state.log.filter((entry) => entry.method !== "GET" && (!table || entry.table === table)),
    fail: (...labels: string[]) => { labels.forEach((label) => state.fail.add(label)); },
    repair: () => { state.fail.clear(); },
    hold: (...labels: string[]) => { labels.forEach((label) => { if (!state.held.has(label)) state.held.set(label, []); }); },
    release: (...labels: string[]) => {
      for (const label of labels) {
        for (const resume of state.held.get(label) ?? []) resume();
        state.held.delete(label);
      }
    },
    /** A session that already existed when the page loaded (stored by the browser): no event, just there. */
    resume: (id: string, email = `${id}@example.com`) => { state.session = { user: { id, email } }; },
    /** Signs in and lets the engine's deferred handler run before resolving. */
    signIn: async (id: string, email = `${id}@example.com`) => { state.session = { user: { id, email } }; emit("SIGNED_IN"); await new Promise((resolve) => setTimeout(resolve, 5)); },
    signOut: async () => { state.session = null; emit("SIGNED_OUT"); await new Promise((resolve) => setTimeout(resolve, 5)); },
    /** What another device would leave on the cloud: the card rated later than anything pending here. */
    cloudRates: (userId: string, wordId: string, type: string, laterReview: string, due: string, reps = 2) => {
      const cards = dbFor(userId).cards;
      const index = cards.findIndex((row) => row.word_id === wordId && row.card_type === type);
      const state_ = { due, stability: 12, difficulty: 5, elapsed_days: 4, scheduled_days: 5, reps, lapses: 0, state: 2, last_review: laterReview };
      const row = index >= 0 ? { ...cards[index]!, fsrs_state: { ...(cards[index]!.fsrs_state as Row), ...state_ }, due_at: due } : { user_id: userId, language: "ja", word_id: wordId, card_type: type, fsrs_state: state_, due_at: due, lapses: 0 };
      Object.assign(row, { payload: { rev: Date.parse(laterReview), dev: "device-b" }, updated_at: "cloud-" + ++counter });
      if (index >= 0) cards[index] = row; else cards.push(row);
    },
  };
}

export type FakeSupabase = ReturnType<typeof createFakeSupabase>;
