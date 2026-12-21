import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyCard, Rating, review } from "@/lib/core/fsrs";
import {
  acknowledge,
  activityRows,
  cardRows,
  initializeUserSync,
  mergeSnapshot,
  outboxCount,
  planPush,
  profileRow,
  pushOutbox,
  recordChanges,
  rowsForSlice,
  textRows,
  wordRows,
  type ProfileRow,
  type RemoteSnapshot,
  type SyncState,
} from "@/lib/sync";
import { clearOwnerSnapshots, loadOwnerSnapshot, saveOwnerSnapshot } from "@/lib/ownerSnapshot";
import { defaultLang, useApp, type StoredCard } from "@/lib/store";

// A PostgREST-shaped stand-in for the Supabase client: reads come from `db`, writes are applied to it
// and logged, and any "METHOD table" in `fail` answers with an error, like a 500 from the cloud.
const fake = vi.hoisted(() => {
  const state = { db: null as unknown as import("@/lib/sync").RemoteSnapshot, log: [] as { table: string; method: string; rows: unknown[]; failed?: boolean }[], fail: new Set<string>() };
  const keyOf = (table: string, row: Record<string, unknown>) =>
    table === "user_languages" ? String(row.language)
      : table === "user_cards" ? `${row.language}:${row.word_id}:${row.card_type}`
        : table === "user_words" || table === "user_mnemonics" ? `${row.language}:${row.word_id}`
          : table === "daily_activity" ? `${row.date}:${row.language}`
            : String(row.id ?? row.user_id);
  const tables: Record<string, () => Record<string, unknown>[]> = {
    profiles: () => (state.db.profile ? [state.db.profile] : []),
    user_languages: () => state.db.langs,
    user_words: () => state.db.words,
    user_cards: () => state.db.cards,
    user_mnemonics: () => state.db.mnemonics,
    custom_words: () => state.db.customWords,
    texts: () => state.db.texts,
    daily_activity: () => state.db.activity,
  };
  const client = {
    from(table: string) {
      const op = { method: "", rows: [] as Record<string, unknown>[], filters: [] as { column: string; value: unknown }[] };
      const execute = async () => {
        const rows = tables[table]?.() ?? [];
        if (state.fail.has(`${op.method} ${table}`)) {
          state.log.push({ table, method: op.method, rows: op.rows, failed: true });
          return { data: null, error: { message: "scripted failure" } };
        }
        state.log.push({ table, method: op.method, rows: op.rows });
        if (op.method === "SELECT") return { data: table === "profiles" ? rows[0] ?? null : rows, error: null };
        if (table === "profiles") {
          if (op.method !== "DELETE") state.db.profile = { ...state.db.profile, ...op.rows[0] } as ProfileRow;
          return { data: null, error: null };
        }
        const matches = (row: Record<string, unknown>) => op.filters.every(({ column, value }) =>
          Array.isArray(value) ? value.includes(row[column]) : row[column] === value);
        if (op.method === "DELETE") {
          const kept = rows.filter((row) => !matches(row));
          state.db[{ user_languages: "langs", user_words: "words", user_cards: "cards", user_mnemonics: "mnemonics", custom_words: "customWords", texts: "texts", daily_activity: "activity" }[table] as "langs"] = kept;
          return { data: null, error: null };
        }
        const next = [...rows];
        for (const row of op.rows) {
          const index = next.findIndex((item) => keyOf(table, item) === keyOf(table, row));
          if (index >= 0) next[index] = { ...next[index]!, ...row };
          else next.push(row);
        }
        state.db[{ user_languages: "langs", user_words: "words", user_cards: "cards", user_mnemonics: "mnemonics", custom_words: "customWords", texts: "texts", daily_activity: "activity" }[table] as "langs"] = next;
        return { data: op.rows, error: null };
      };
      const q: Record<string, unknown> = {
        upsert: (rows: unknown) => { op.method = "UPSERT"; op.rows = Array.isArray(rows) ? rows as Record<string, unknown>[] : [rows as Record<string, unknown>]; return q; },
        update: (row: unknown) => { op.method = "UPDATE"; op.rows = [row as Record<string, unknown>]; return q; },
        delete: () => { op.method = "DELETE"; return q; },
        eq: (column: string, value: unknown) => { op.filters.push({ column, value }); return q; },
        in: (column: string, value: unknown[]) => { op.filters.push({ column, value }); return q; },
        not: (column: string, _operator: string, value: unknown) => { op.filters.push({ column, value }); return q; },
        order: () => q,
      };
      q.select = () => { op.method = "SELECT"; return q; };
      q.maybeSingle = async () => execute();
      q.single = async () => execute();
      q.then = (onFulfilled: (value: unknown) => unknown, onRejected: (value: unknown) => unknown) => execute().then(onFulfilled, onRejected);
      return q;
    },
  };
  return { state, client };
});

vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const TEXT_ID = "33333333-3333-4333-8333-333333333333";
const DAY = "2026-12-21";
const DAY_MS = Date.parse(`${DAY}T13:00:00.000Z`);

const card = (wordId: string, type: StoredCard["type"], at = DAY_MS): StoredCard => ({
  id: `ja:${type}:${wordId}`, lang: "ja", wordId, type, lapses: 0, card: review(createEmptyCard(new Date(at)), Rating.Good, new Date(at)),
});

/** A state with a finished coffee reading: one text, five words, five cards, ten minutes. */
function studied(overrides: Partial<SyncState> = {}): SyncState {
  const words = ["chikaku", "mise", "kissaten", "yomu", "daisuki"];
  return {
    ...useApp.getState(),
    ownerId: null,
    onboarded: true,
    langs: [defaultLang("ja")],
    wordStatus: Object.fromEntries(words.map((word) => [`ja:${word}`, "learning" as const])),
    cards: words.map((word, index) => card(word, (["R2", "K", "R3", "K", "R1"] as const)[index]!)),
    library: [{ id: TEXT_ID, textId: "ja-coffee", lang: "ja", topic: "咖啡", date: DAY, theme: 6, newWords: 5, series: 1 }],
    doneByDate: { [DAY]: { A: ["ja"], B: ["ja"], minutes: 10, minutesByLang: { ja: 10 }, newWordsByLang: { ja: 5 }, reviewsByLang: { ja: 6 }, reviewsOkByLang: { ja: 5 } } },
    ...overrides,
  };
}

/** What the cloud would hold if exactly this state had been synced for this user. */
function snapshotFor(userId: string, state: SyncState): RemoteSnapshot {
  return {
    profile: profileRow(userId, state),
    langs: state.langs.map((lang) => ({ user_id: userId, language: lang.code, mode: lang.mode, daily_new_limit: lang.dailyLimit, theme_no: lang.theme, accent_pref: lang.accent ?? null })),
    words: wordRows(userId, state),
    cards: cardRows(userId, state.cards),
    mnemonics: [],
    customWords: [],
    texts: textRows(userId, state.library),
    activity: activityRows(userId, state.doneByDate),
  };
}

const cloud = (userId: string, state: SyncState, onboarded = true) => ({
  ...snapshotFor(userId, state),
  profile: { ...profileRow(userId, state), onboarded },
});

const empty = (onboarded = true): RemoteSnapshot => ({
  profile: { ...profileRow(USER, useApp.getState()), onboarded },
  langs: [], words: [], cards: [], mnemonics: [], customWords: [], texts: [], activity: [],
});

const apply = (state: SyncState) => useApp.setState(state);
const writeTo = (table: "texts" | "cards" | "words" | "activity" | "langs" | "customWords", method = "UPSERT") => fake.state.fail.add(`${method} ${table}`);

beforeEach(() => {
  fake.state.log = [];
  fake.state.fail = new Set();
  clearOwnerSnapshots();
  useApp.getState().reset();
});

describe("signing in never discards what is on the device", () => {
  it("reviewer scenario: guest progress survives signing in to an already set-up account with no activity", async () => {
    apply(studied());
    fake.state.db = empty(true);
    const pending = await initializeUserSync(USER);
    const state = useApp.getState();
    expect(state.ownerId).toBe(USER);
    expect(state.library.map((entry) => entry.textId)).toEqual(["ja-coffee"]);
    expect(state.cards).toHaveLength(5);
    expect(Object.keys(state.wordStatus)).toHaveLength(5);
    expect(state.doneByDate[DAY]?.minutes).toBe(10);
    expect(pending).toBeGreaterThan(0);

    // The guest's work is then written into the account.
    const outcome = await pushOutbox(USER, planPush(USER, state, state.outbox));
    expect(outcome.failed).toEqual([]);
    expect(fake.state.db.texts).toHaveLength(1);
    expect(fake.state.db.cards).toHaveLength(5);
    expect(fake.state.db.words).toHaveLength(5);
    expect(fake.state.db.activity).toHaveLength(1);
    expect(acknowledge(state.outbox, outcome.pushed, USER, useApp.getState())).toEqual({});
  });

  it("guest data merges into a brand-new account as well, including the onboarding flag", async () => {
    apply(studied());
    fake.state.db = empty(false);
    await initializeUserSync(USER);
    const state = useApp.getState();
    expect(state.onboarded).toBe(true);
    expect(state.outbox.profile?.upsert).toEqual(["profile"]);
    await pushOutbox(USER, planPush(USER, state, state.outbox));
    expect(fake.state.db.profile?.onboarded).toBe(true);
    expect(fake.state.db.texts).toHaveLength(1);
  });

  it("a fresh device with nothing on it simply receives the account", async () => {
    apply({ ...useApp.getState(), ownerId: null, onboarded: false });
    fake.state.db = cloud(USER, studied({ ownerId: USER }));
    const pending = await initializeUserSync(USER);
    const state = useApp.getState();
    expect(state.library).toHaveLength(1);
    expect(state.cards).toHaveLength(5);
    expect(state.doneByDate[DAY]?.minutes).toBe(10);
    expect(pending).toBe(0);
  });

  it("keeps a copy of the guest data under \"guest\" before merging", async () => {
    apply(studied());
    fake.state.db = empty(true);
    await initializeUserSync(USER);
    const saved = loadOwnerSnapshot("guest");
    expect(saved?.state.library).toHaveLength(1);
  });
});

describe("a failed write is retried, never dropped", () => {
  it("reviewer scenario: writes fail, the page is killed, the app reopens with the cloud still behind", async () => {
    // Signed in, studied, the cloud answered 500 for words, texts and activity; only the cards got through.
    apply(studied({ ownerId: USER }));
    fake.state.db = cloud(USER, { ...studied({ ownerId: USER }), library: [], wordStatus: {}, doneByDate: {} });
    const outbox = recordChanges({}, { ...useApp.getState(), wordStatus: {}, library: [], doneByDate: {} }, useApp.getState(), ["wordStatus", "library", "doneByDate"]);
    apply({ ...useApp.getState(), outbox });
    expect(outboxCount(outbox)).toBeGreaterThan(0);

    // Reopen: the pull succeeds and the cloud has none of it.
    await initializeUserSync(USER);
    const state = useApp.getState();
    expect(state.library).toHaveLength(1);
    expect(Object.keys(state.wordStatus)).toHaveLength(5);
    expect(state.doneByDate[DAY]?.minutes).toBe(10);
    expect(outboxCount(state.outbox)).toBeGreaterThan(0);

    // The cloud is back: everything pending is written and acknowledged.
    const outcome = await pushOutbox(USER, planPush(USER, state, state.outbox));
    expect(outcome.failed).toEqual([]);
    expect(fake.state.db.texts).toHaveLength(1);
    expect(fake.state.db.words).toHaveLength(5);
    expect(fake.state.db.activity).toHaveLength(1);
    apply({ ...useApp.getState(), outbox: acknowledge(state.outbox, outcome.pushed, USER, useApp.getState()) });
    expect(useApp.getState().outbox).toEqual({});
  });

  it("a slice whose write fails stays pending while the others are acknowledged", async () => {
    const before = studied({ ownerId: USER, library: [], doneByDate: {} });
    apply(before);
    fake.state.db = cloud(USER, before);
    apply({ ...before, library: studied().library, doneByDate: studied().doneByDate });
    const outbox = recordChanges({}, before, useApp.getState(), ["library", "doneByDate"]);
    writeTo("texts");
    const outcome = await pushOutbox(USER, planPush(USER, useApp.getState(), outbox));
    expect(outcome.failed).toEqual(["library"]);
    const next = acknowledge(outbox, outcome.pushed, USER, useApp.getState());
    expect(next.doneByDate).toBeUndefined();
    expect(next.library?.upsert).toEqual([TEXT_ID]);
    expect(fake.state.db.activity).toHaveLength(1);
    expect(fake.state.db.texts).toHaveLength(0);
  });

  it("changes made while offline on a second device stay on that device until the cloud confirms them", async () => {
    // Device B last synced `old`, then reviewed one card offline; the account moved on elsewhere.
    const old = studied({ ownerId: USER });
    apply(old);
    const later = Date.parse("2026-12-22T13:00:00.000Z");
    const offlineCard = { ...old.cards[0]!, card: review(old.cards[0]!.card, Rating.Good, new Date(later)) };
    apply({ ...old, cards: [offlineCard, ...old.cards.slice(1)] });
    const outbox = recordChanges({}, old, useApp.getState(), ["cards"]);
    expect(outbox.cards?.upsert).toEqual(["ja:chikaku:R2"]);
    // While offline the cloud gained a text and a newer review of another card.
    const elsewhere = studied({ ownerId: USER });
    const cloudCard = { ...elsewhere.cards[1]!, card: review(elsewhere.cards[1]!.card, Rating.Easy, new Date(later)) };
    fake.state.db = cloud(USER, { ...elsewhere, library: [...elsewhere.library, { ...elsewhere.library[0]!, id: "44444444-4444-4444-8444-444444444444", textId: "ja-cat", topic: "我的猫" }], cards: [elsewhere.cards[0]!, cloudCard, ...elsewhere.cards.slice(2)] });
    apply({ ...useApp.getState(), outbox });

    await initializeUserSync(USER);
    const state = useApp.getState();
    // Only the offline change is kept over the cloud; everything else takes the cloud copy.
    expect(state.cards[0]?.card.last_review?.toISOString()).toBe(new Date(later).toISOString());
    expect(state.cards[1]?.card.last_review?.toISOString()).toBe(new Date(later).toISOString());
    expect(state.library.map((entry) => entry.textId).sort()).toEqual(["ja-cat", "ja-coffee"]);
    expect(outboxCount(state.outbox)).toBe(1);
    expect(state.outbox.cards?.upsert).toEqual(["ja:chikaku:R2"]);
  });
});

describe("a device with older data never pushes it over newer work", () => {
  it("second device with a clean outbox takes the cloud copy unchanged and writes nothing", async () => {
    const stale = studied({ ownerId: USER });
    apply({ ...stale, outbox: {} });
    const newer = Date.parse("2026-12-23T13:00:00.000Z");
    const remote = studied({ ownerId: USER });
    remote.cards = remote.cards.map((item) => ({ ...item, card: review(item.card, Rating.Good, new Date(newer)) }));
    fake.state.db = cloud(USER, { ...remote, library: [...remote.library, { ...remote.library[0]!, id: "44444444-4444-4444-8444-444444444444", textId: "ja-cat", topic: "我的猫" }], doneByDate: { ...remote.doneByDate, "2026-12-22": { A: ["ja"], minutes: 7, minutesByLang: { ja: 7 } } } });
    await initializeUserSync(USER);
    const state = useApp.getState();
    expect(state.library).toHaveLength(2);
    expect(state.doneByDate["2026-12-22"]?.minutes).toBe(7);
    expect(state.cards.every((item) => item.card.last_review?.getTime() === newer)).toBe(true);
    expect(planPush(USER, state, state.outbox)).toEqual({});
  });

  it("mergeSnapshot keeps the cloud copy when nothing local is unconfirmed", () => {
    const stale = studied({ ownerId: USER });
    const remoteState = studied({ ownerId: USER });
    remoteState.library = [];
    const remote = cloud(USER, remoteState);
    const merged = mergeSnapshot(USER, { snapshot: remote, local: stale, outbox: {}, everything: false });
    expect(merged.snapshot.texts).toEqual([]);
    expect(merged.outbox).toEqual({});
  });
});

describe("merge rules", () => {
  const remoteWith = (state: SyncState) => cloud(USER, state);

  it("guest merge: for the same card, the later review wins whichever side it is on", () => {
    const guest = studied();
    const later = Date.parse("2026-12-24T13:00:00.000Z");
    const account = studied({ ownerId: USER });
    account.cards = account.cards.map((item, index) => (index === 0 ? { ...item, card: review(item.card, Rating.Good, new Date(later)) } : item));
    const merged = mergeSnapshot(USER, { snapshot: remoteWith(account), local: guest, outbox: {}, everything: true });
    const chikaku = merged.snapshot.cards.find((row) => row.word_id === "chikaku")!;
    expect((chikaku.fsrs_state as { last_review: Date }).last_review.toISOString()).toBe(new Date(later).toISOString());
    const mise = merged.snapshot.cards.find((row) => row.word_id === "mise")!;
    expect((mise.fsrs_state as { last_review: Date }).last_review.getTime()).toBe(DAY_MS);
  });

  it("activity keeps the larger count of each field and unions the session kinds", () => {
    const guest = studied();
    const account = studied({ ownerId: USER });
    account.doneByDate = { [DAY]: { C: ["ja"], minutes: 4, minutesByLang: { ja: 4 }, reviewsByLang: { ja: 2 }, reviewsOkByLang: { ja: 2 } } };
    const merged = mergeSnapshot(USER, { snapshot: remoteWith(account), local: guest, outbox: {}, everything: true });
    const row = merged.snapshot.activity[0]!;
    expect(row.minutes).toBe(10);
    expect([...(row.kinds as string[])].sort()).toEqual(["A", "B", "C"]);
    expect(row.reviews).toBe(6);
  });

  it("guest settings only override the account once the guest actually set them up", () => {
    const untouched = { ...useApp.getState(), ownerId: null, onboarded: false };
    const merged = mergeSnapshot(USER, { snapshot: remoteWith(studied({ ownerId: USER, displayName: "Owner" })), local: untouched, outbox: {}, everything: true });
    expect(merged.snapshot.profile?.display_name).toBe("Owner");
    expect(merged.outbox).toEqual({});
  });
});

describe("another account's data is set aside, not merged", () => {
  it("signing in as someone else keeps the first account's unsynced work for when they return", async () => {
    const mine = studied({ ownerId: OTHER });
    apply({ ...mine, outbox: { library: { upsert: [TEXT_ID], remove: [] } } });
    fake.state.db = empty(true);
    await initializeUserSync(USER);
    expect(useApp.getState().ownerId).toBe(USER);
    expect(useApp.getState().library).toEqual([]);
    expect(loadOwnerSnapshot(OTHER)?.outbox.library?.upsert).toEqual([TEXT_ID]);

    // The first account comes back on this device: its pending text is still there and is written.
    apply({ ...useApp.getState(), ownerId: USER });
    fake.state.db = { ...empty(true), profile: { ...profileRow(OTHER, mine), onboarded: true } };
    const pending = await initializeUserSync(OTHER);
    expect(useApp.getState().library.map((entry) => entry.id)).toEqual([TEXT_ID]);
    expect(pending).toBeGreaterThan(0);
    await pushOutbox(OTHER, planPush(OTHER, useApp.getState(), useApp.getState().outbox));
    expect(fake.state.db.texts.map((row) => row.id)).toEqual([TEXT_ID]);
  });
});

describe("a sign-out keeps unsynced work for the next sign-in", () => {
  it("reviewer scenario: sign-out while a write keeps failing, then sign back in on the same device", async () => {
    const mine = studied({ ownerId: USER });
    // The text never reached the cloud; everything else did.
    fake.state.db = cloud(USER, { ...mine, library: [] });
    apply({ ...mine, outbox: { library: { upsert: [TEXT_ID], remove: [] } } });
    // What the provider does on sign-out: keep a copy for the account, then clear the device.
    saveOwnerSnapshot(USER, useApp.getState());
    useApp.getState().reset();
    expect(useApp.getState().library).toEqual([]);

    await initializeUserSync(USER);
    const state = useApp.getState();
    expect(state.library.map((entry) => entry.id)).toEqual([TEXT_ID]);
    expect(state.cards).toHaveLength(5);
    expect(state.outbox.library?.upsert).toEqual([TEXT_ID]);
    await pushOutbox(USER, planPush(USER, state, state.outbox));
    expect(fake.state.db.texts.map((row) => row.id)).toEqual([TEXT_ID]);
  });
});

describe("outbox bookkeeping", () => {
  it("records added, changed and removed rows and keeps them until acknowledged", () => {
    const before = studied({ ownerId: USER });
    apply(before);
    const after = {
      ...before,
      wordStatus: { ...before.wordStatus, "ja:kissaten": "mastered" as const, "ja:neko": "learning" as const },
      customWords: [{ id: "55555555-5555-4555-8555-555555555555", lang: "ja" as const, s: "手帳", addedAt: 1 }],
    };
    delete (after.wordStatus as Record<string, string>)["ja:yomu"];
    apply(after);
    const outbox = recordChanges({}, before, after, ["wordStatus", "customWords"]);
    expect(new Set(outbox.wordStatus?.upsert)).toEqual(new Set(["ja:kissaten", "ja:neko"]));
    expect(outbox.wordStatus?.remove).toEqual(["ja:yomu"]);
    expect(outbox.customWords?.upsert).toEqual(["55555555-5555-4555-8555-555555555555"]);

    // A later unrelated change adds to the outbox without dropping what is still pending.
    const again = { ...after, library: [] };
    const next = recordChanges(outbox, after, again, ["library"]);
    expect(next.wordStatus?.remove).toEqual(["ja:yomu"]);
    expect(next.library?.remove).toEqual([TEXT_ID]);
    expect(outboxCount(next)).toBe(5);

    const plan = planPush(USER, again, next);
    expect(plan.wordStatus?.upsert.map((item) => item.key).sort()).toEqual(["ja:kissaten", "ja:neko"]);
    expect(plan.library?.upsert).toEqual([]);
    expect(plan.library?.remove).toEqual([TEXT_ID]);
  });

  it("acknowledges only what was written; a key changed again during the write stays pending", async () => {
    const state = studied({ ownerId: USER });
    apply(state);
    fake.state.db = cloud(USER, { ...state, wordStatus: {} });
    const outbox = { wordStatus: { upsert: ["ja:kissaten", "ja:yomu"], remove: [] } };
    const plan = planPush(USER, useApp.getState(), outbox);
    const outcome = await pushOutbox(USER, plan);
    // The user marks another word while the write is in flight.
    apply({ ...useApp.getState(), wordStatus: { ...useApp.getState().wordStatus, "ja:yomu": "mastered" } });
    const next = acknowledge(outbox, outcome.pushed, USER, useApp.getState());
    expect(next.wordStatus?.upsert).toEqual(["ja:yomu"]);
  });

  it("rowsForSlice keys match the keys the cloud rows carry", () => {
    const state = studied();
    const keys = (slice: Parameters<typeof rowsForSlice>[1]) => rowsForSlice(USER, slice, state).map((item) => item.key).sort();
    expect(keys("cards")).toEqual(["ja:chikaku:R2", "ja:daisuki:R1", "ja:kissaten:R3", "ja:mise:K", "ja:yomu:K"]);
    expect(keys("wordStatus")).toEqual(["ja:chikaku", "ja:daisuki", "ja:kissaten", "ja:mise", "ja:yomu"]);
    expect(keys("library")).toEqual([TEXT_ID]);
    expect(keys("doneByDate")).toEqual([`${DAY}:ja`]);
    expect(keys("langs")).toEqual(["ja"]);
  });
});

describe("owner snapshots", () => {
  it("saves only when there is progress and never throws on a full storage", () => {
    expect(saveOwnerSnapshot("guest", { ...studied(), library: [], cards: [], wordStatus: {}, doneByDate: {}, outbox: {} })).toBe(false);
    expect(saveOwnerSnapshot("guest", studied())).toBe(true);
    const full = { getItem: () => "{}", setItem: () => { throw new Error("QuotaExceededError"); } };
    expect(saveOwnerSnapshot("guest", studied(), full)).toBe(false);
    expect(saveOwnerSnapshot("", studied())).toBe(false);
  });
});
