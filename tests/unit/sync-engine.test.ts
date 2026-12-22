import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Rating } from "@/lib/core/fsrs";
import { clearOwnerSnapshots, loadOwnerSnapshot } from "@/lib/ownerSnapshot";
import { GUEST_OWNER, useApp } from "@/lib/store";
import {
  DAY, OTHER, TEXT_CAT, TEXT_COFFEE, T0, USER, apply, card, finishReading, launch, lastReview, rate, relaunch, seedCloud, studied, text,
} from "./sync-harness";
import { createFakeSupabase } from "./fakeSupabase";
import type { SyncStatus } from "@/lib/syncEngine";

// The app's Supabase client is replaced by the stand-in built in beforeEach.
const holder = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@/lib/supabase", () => ({ get supabase() { return holder.client; } }));

const engines: { stop: () => void }[] = [];
let fake: ReturnType<typeof createFakeSupabase>;
const track = <T extends { stop: () => void }>(engine: T) => { engines.push(engine); return engine; };

beforeEach(() => {
  fake = createFakeSupabase();
  holder.client = fake.client;
  localStorage.clear();
  clearOwnerSnapshots();
  useApp.getState().reset();
});
afterEach(() => { for (const engine of engines.splice(0)) engine.stop(); });

const local = () => useApp.getState();
const minutes = (date = DAY) => local().doneByDate[date]?.minutes ?? 0;
const cloudTexts = (user = USER) => fake.db(user).texts.length;
const cloudWords = (user = USER) => fake.db(user).words.length;
const cloudCard = (wordId: string, type: string, user = USER) => fake.db(user).cards.find((row) => row.word_id === wordId && row.card_type === type) as { fsrs_state: { last_review?: string; reps?: number; due?: string } } | undefined;

describe("a slow startup never costs work done meanwhile (review round 2, blocker 1)", () => {
  it("keeps a reading finished while the first pull is still running, then writes it", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER }));
    apply({ ...studied({ ownerId: USER }), outbox: {} });
    fake.resume(USER);
    fake.hold("GET profiles");
    const statuses: SyncStatus[] = [];
    const engine = track(await launch(fake, statuses, { settle: false }));
    expect(statuses.at(-1)?.phase).toBe("connecting");
    expect(fake.state.log.filter((entry) => entry.label === "GET profiles")).toHaveLength(1);

    finishReading(text(TEXT_CAT, "ja-cat", "我的猫", T0 + 60_000), ["takusan", "neru", "daidokoro", "heya"], 2);
    expect(local().library).toHaveLength(2);
    expect(Object.keys(local().wordStatus)).toHaveLength(9);
    expect(minutes()).toBe(12);
    expect(Object.keys(local().outbox[USER] ?? {})).toEqual(expect.arrayContaining(["library", "wordStatus", "doneByDate"]));

    fake.release("GET profiles");
    await engine.idle();
    expect(statuses.at(-1)?.phase).toBe("ready");
    expect(local().library).toHaveLength(2);
    expect(Object.keys(local().wordStatus)).toHaveLength(9);
    expect(minutes()).toBe(12);
    expect(local().outbox[USER]).toBeUndefined();
    expect(cloudTexts()).toBe(2);
    expect(cloudWords()).toBe(9);
    expect(fake.db(USER).activity[0]?.minutes).toBe(12);
  });

  it("keeps a rating made while the first pull is running", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER }));
    apply({ ...studied({ ownerId: USER }), outbox: {} });
    fake.resume(USER);
    fake.hold("GET profiles");
    const engine = track(await launch(fake, [], { settle: false }));
    const at = T0 + 3_600_000;
    rate("chikaku", "R2", Rating.Good, at);
    fake.release("GET profiles");
    await engine.idle();
    expect(lastReview("chikaku", "R2")).toBe(at);
    expect(Date.parse(cloudCard("chikaku", "R2")!.fsrs_state.last_review!)).toBe(at);
    expect(fake.db(USER).review_logs).toHaveLength(1);
  });
});

describe("signing out while a pull is running (review round 2, blocker 2a)", () => {
  it("does not resurrect the signed-out account when the held pull lands", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER }));
    apply({ ...studied({ ownerId: USER }), outbox: {} });
    fake.resume(USER);
    fake.hold("GET profiles");
    const engine = track(await launch(fake, [], { settle: false }));
    await fake.signOut();
    expect(local().ownerId).toBeNull();
    expect(local().library).toEqual([]);
    fake.release("GET profiles");
    await engine.idle();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(local().ownerId).toBeNull();
    expect(local().library).toEqual([]);
    expect(fake.state.session).toBeNull();
    expect(engine.status().phase).toBe("guest");
  });

  it("keeps the account's unsynced work under the account and leaves the device as a guest", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER, library: [], doneByDate: {} }));
    apply({ ...studied({ ownerId: USER }), outbox: { [USER]: { library: { upsert: [{ key: TEXT_COFFEE, rev: 1 }], remove: [] } } } });
    fake.resume(USER);
    fake.hold("GET profiles");
    const engine = track(await launch(fake, [], { settle: false }));
    await fake.signOut();
    fake.release("GET profiles");
    await engine.idle();
    expect(local().ownerId).toBeNull();
    expect(loadOwnerSnapshot(USER)?.state.library).toHaveLength(1);
    expect(local().outbox[USER]?.library?.upsert).toHaveLength(1);
    expect(cloudTexts()).toBe(0);
  });
});

describe("a session whose account cannot be reached (review round 2, blocker 2b)", () => {
  it("never reports synced, and signing out leaves the guest's work untouched", async () => {
    apply(studied());
    fake.db(OTHER);
    fake.fail("GET profiles");
    const statuses: SyncStatus[] = [];
    const engine = track(await launch(fake, statuses));
    await fake.signIn(OTHER, "someone@example.com");
    await engine.idle();
    expect(engine.status()).toMatchObject({ phase: "connecting", email: "someone@example.com", unsynced: 0 });

    finishReading(text(TEXT_CAT, "ja-cat", "我的猫", T0 + 60_000), ["takusan", "neru"], 2);
    expect(local().library).toHaveLength(2);
    expect(engine.status().phase).not.toBe("ready");

    await fake.signOut();
    expect(local().ownerId).toBeNull();
    expect(local().library).toHaveLength(2);
    expect(Object.keys(local().wordStatus)).toHaveLength(7);
    expect(minutes()).toBe(12);
    expect(engine.status().phase).toBe("guest");

    fake.repair();
    await fake.signIn(OTHER, "someone@example.com");
    await engine.idle();
    expect(engine.status().phase).toBe("ready");
    expect(cloudTexts(OTHER)).toBe(2);
    expect(local().library).toHaveLength(2);
  });

  it("keeps the account's own data usable offline and syncs it when the cloud answers", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER }));
    apply({ ...studied({ ownerId: USER }), outbox: {} });
    fake.resume(USER);
    fake.fail("GET profiles");
    const engine = track(await launch(fake));
    expect(engine.status().phase).toBe("offline");
    rate("mise", "K", Rating.Good, T0 + 60_000);
    expect(fake.writes()).toHaveLength(0);
    fake.repair();
    await engine.retryNow();
    await engine.idle();
    expect(engine.status().phase).toBe("ready");
    expect(cloudCard("mise", "K")?.fsrs_state.reps).toBeGreaterThanOrEqual(1);
  });
});

describe("an account's dataset without a session", () => {
  it("keeps the data, journals edits for the account and writes nothing until it is signed in again", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER, library: [] }));
    apply({ ...studied({ ownerId: USER }), outbox: {} });
    const engine = track(await launch(fake));
    expect(engine.status()).toMatchObject({ phase: "offline", email: null });
    finishReading(text(TEXT_CAT, "ja-cat", "我的猫", T0 + 60_000), ["takusan"], 2);
    expect(local().library).toHaveLength(2);
    expect(local().outbox[USER]?.library?.upsert).toHaveLength(1);
    expect(fake.writes()).toHaveLength(0);
    await fake.signIn(USER, "owner@example.com");
    await engine.idle();
    expect(engine.status().phase).toBe("ready");
    expect(cloudTexts()).toBe(2);
    expect(local().outbox[USER]).toBeUndefined();
  });
});

describe("guest data joining a set-up account (review round 2, blocker 3)", () => {
  it("keeps the account's preferences and word statuses and adds the guest's learning records", async () => {
    const account = studied({ ownerId: USER, displayName: "original", langs: [{ code: "ja", mode: "main", dailyLimit: 15, theme: 12 }], library: [], wordStatus: { "ja:kissaten": "mastered" as const }, cards: [] });
    seedCloud(fake, USER, account);
    apply({ ...studied(), wordStatus: { ...studied().wordStatus, "ja:kissaten": "learning" } });

    const engine = track(await launch(fake));
    await fake.signIn(USER, "owner@example.com");
    await engine.idle();
    expect(engine.status().phase).toBe("ready");
    const db = fake.db(USER);
    expect(db.langs[0]).toMatchObject({ theme_no: 12, daily_new_limit: 15 });
    expect(db.profile?.display_name).toBe("original");
    expect(db.words.find((row) => row.word_id === "kissaten")?.status).toBe("mastered");
    expect(db.texts).toHaveLength(1);
    expect(db.words).toHaveLength(5);
    expect(db.cards).toHaveLength(5);
    expect(local().langs[0]).toMatchObject({ theme: 12, dailyLimit: 15 });
    expect(local().library).toHaveLength(1);
    expect(local().settingsChoice).toBe(true);
  });

  it("gives a brand-new account everything the guest has", async () => {
    apply(studied({ displayName: "Guest Name" }));
    fake.db(OTHER).profile = { ...fake.db(OTHER).profile!, onboarded: false };
    const engine = track(await launch(fake));
    await fake.signIn(OTHER, "new@example.com");
    await engine.idle();
    expect(fake.db(OTHER).profile).toMatchObject({ onboarded: true, display_name: "Guest Name" });
    expect(cloudTexts(OTHER)).toBe(1);
    expect(local().settingsChoice).toBe(false);
  });
});

describe("an older pending card meets a newer rating from another device (review round 2, blocker 4)", () => {
  it("takes the cloud's newer card at reconciliation and writes nothing stale", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER }));
    apply({ ...studied({ ownerId: USER }), outbox: {} });
    fake.resume(USER);
    const engine = track(await launch(fake));
    fake.fail("POST user_cards", "PATCH user_cards", "POST review_logs", "POST daily_activity", "PATCH daily_activity");
    const at = T0 + 60_000;
    rate("chikaku", "R2", Rating.Good, at);
    await engine.flush();
    expect(local().outbox[USER]?.cards?.upsert).toHaveLength(1);
    const later = T0 + 86_400_000;
    fake.cloudRates(USER, "chikaku", "R2", new Date(later).toISOString(), new Date(later + 5 * 86_400_000).toISOString(), 2);
    engine.stop();

    fake.repair();
    const again = track(await relaunch(fake, null));
    await again.flush();
    await again.idle();
    expect(lastReview("chikaku", "R2")).toBe(later);
    expect(cloudCard("chikaku", "R2")!.fsrs_state).toMatchObject({ reps: 2, last_review: new Date(later).toISOString() });
    expect(local().outbox[USER]).toBeUndefined();
  });

  it("checks the cloud again right before writing, so a card advanced in between is not rolled back", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER }));
    apply({ ...studied({ ownerId: USER }), outbox: {} });
    fake.resume(USER);
    fake.fail("POST user_cards", "PATCH user_cards");
    const engine = track(await launch(fake));
    rate("chikaku", "R2", Rating.Good, T0 + 60_000);
    await engine.flush();
    expect(local().outbox[USER]?.cards?.upsert).toHaveLength(1);
    const later = T0 + 86_400_000;
    fake.cloudRates(USER, "chikaku", "R2", new Date(later).toISOString(), new Date(later + 5 * 86_400_000).toISOString(), 2);
    fake.repair();
    await engine.flush();
    expect(cloudCard("chikaku", "R2")!.fsrs_state.reps).toBe(2);
    expect(lastReview("chikaku", "R2")).toBe(later);
    expect(local().outbox[USER]?.cards).toBeUndefined();
  });

  it("pushes the device's newer card back when the cloud holds an older one", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER }));
    apply({ ...studied({ ownerId: USER }), outbox: {} });
    fake.resume(USER);
    const at = T0 + 86_400_000;
    fake.cloudRates(USER, "mise", "K", new Date(T0 - 86_400_000).toISOString(), new Date(T0).toISOString(), 1);
    apply({ ...local(), cards: local().cards.map((item) => (item.wordId === "mise" ? card("mise", "K", at) : item)), outbox: {} });
    const engine = track(await launch(fake));
    await engine.flush();
    expect(Date.parse(cloudCard("mise", "K")!.fsrs_state.last_review!)).toBe(at);
    expect(lastReview("mise", "K")).toBe(at);
  });
});

describe("work in progress and pending work across sign-out", () => {
  const generated = { id: "gen-1", lang: "ja" as const, themeNo: 6, topic: "公園", genre: "any" as const, title: "T", stage: 1 as const, fallback: false, sentences: [], words: {}, exercises: [], report: { round: 1, checks: [], naturalness: 4, violations: [] } };

  it("brings back a paused session and its generated text for their own account only", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER }));
    apply({ ...studied({ ownerId: USER }), outbox: {}, generatedTexts: { "gen-1": generated }, session: { lang: "ja", textId: "gen-1", topic: "公園", themeNo: 6, genre: "any", step: "reading", startedAt: T0, exerciseIdx: 0, correct: 0 } });
    fake.resume(USER);
    const engine = track(await launch(fake));
    await fake.signOut();
    expect(local().session).toBeNull();
    expect(local().generatedTexts).toEqual({});
    await fake.signIn(USER, "owner@example.com");
    await engine.idle();
    expect(local().session?.textId).toBe("gen-1");
    expect(local().generatedTexts["gen-1"]).toBeDefined();
    expect(local().library).toHaveLength(1);
    await fake.signOut();
    await fake.signIn(OTHER, "other@example.com");
    await engine.idle();
    expect(local().ownerId).toBe(OTHER);
    expect(local().session).toBeNull();
    expect(local().generatedTexts).toEqual({});
  });

  it("keeps each account's journal with that account through sign-out and back", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER, library: [] }));
    seedCloud(fake, OTHER, studied({ ownerId: OTHER }));
    apply({ ...studied({ ownerId: USER }), outbox: { [USER]: { library: { upsert: [{ key: TEXT_COFFEE, rev: 1 }], remove: [] } } } });
    fake.resume(USER);
    fake.fail("POST texts");
    const engine = track(await launch(fake));
    expect(local().outbox[USER]?.library?.upsert).toHaveLength(1);
    await fake.signIn(OTHER, "other@example.com");
    await engine.idle();
    expect(local().ownerId).toBe(OTHER);
    expect(local().outbox[USER]?.library?.upsert).toHaveLength(1);
    expect(loadOwnerSnapshot(USER)?.state.library).toHaveLength(1);
    expect(cloudTexts(USER)).toBe(0);

    await fake.signOut();
    expect(local().outbox[USER]?.library?.upsert).toHaveLength(1);
    fake.repair();
    await fake.signIn(USER, "owner@example.com");
    await engine.idle();
    expect(local().library).toHaveLength(1);
    expect(cloudTexts(USER)).toBe(1);
    expect(local().outbox[USER]).toBeUndefined();
  });

  it("replays an accepted log once without collapsing separate taps at the same time", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER }));
    apply({ ...studied({ ownerId: USER }), outbox: {} });
    fake.resume(USER);
    const engine = track(await launch(fake));
    rate("yomu", "K", Rating.Again, T0 + 60_000);
    const pending = structuredClone(local().outbox[USER]!.reviewLogs);
    await engine.flush();
    expect(fake.db(USER).review_logs).toHaveLength(1);
    // Resume from the last persisted journal as if the first response was lost.
    apply({ ...local(), outbox: { [USER]: { reviewLogs: pending } } });
    rate("yomu", "K", Rating.Good, T0 + 60_000);
    await engine.flush();
    expect(fake.db(USER).review_logs.map((row) => row.rating)).toEqual([Rating.Again, Rating.Good]);
    expect(local().outbox[USER]?.reviewLogs).toBeUndefined();
  });

  it("retries a failed review log until the cloud takes it", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER }));
    apply({ ...studied({ ownerId: USER }), outbox: {} });
    fake.resume(USER);
    const engine = track(await launch(fake));
    fake.fail("POST review_logs");
    rate("yomu", "K", Rating.Good, T0 + 60_000);
    await engine.flush();
    expect(local().outbox[USER]?.reviewLogs?.upsert).toHaveLength(1);
    expect(fake.db(USER).review_logs).toHaveLength(0);
    expect(fake.db(USER).cards.find((row) => row.word_id === "yomu")).toBeDefined();
    fake.repair();
    await engine.flush();
    expect(fake.db(USER).review_logs).toHaveLength(1);
    expect(local().outbox[USER]?.reviewLogs).toBeUndefined();
  });
});

describe("journal bookkeeping", () => {
  it("stamps changed, added and removed keys and keeps them until a write confirms them", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER }));
    const before = { ...studied({ ownerId: USER }), outbox: {} };
    apply(before);
    fake.resume(USER);
    const engine = track(await launch(fake));
    await engine.flush();
    expect(fake.writes()).toHaveLength(0);

    const after = { ...before, wordStatus: { ...before.wordStatus, "ja:kissaten": "mastered" as const, "ja:neko": "learning" as const }, customWords: [{ id: "55555555-5555-4555-8555-555555555555", lang: "ja" as const, s: "手帳", addedAt: 1 }] };
    delete (after.wordStatus as Record<string, string>)["ja:yomu"];
    apply(after);
    const journal = local().outbox[USER]!;
    expect(new Set(journal.wordStatus?.upsert.map((entry) => entry.key))).toEqual(new Set(["ja:kissaten", "ja:neko"]));
    expect(journal.wordStatus?.remove.map((entry) => entry.key)).toEqual(["ja:yomu"]);
    expect(journal.customWords?.upsert.map((entry) => entry.key)).toEqual(["55555555-5555-4555-8555-555555555555"]);
    await engine.flush();
    await engine.idle();
    expect(local().outbox[USER]).toBeUndefined();
    expect(fake.db(USER).words.some((row) => row.word_id === "yomu")).toBe(false);
    expect(fake.db(USER).words.find((row) => row.word_id === "kissaten")?.status).toBe("mastered");
    expect(fake.db(USER).customWords).toHaveLength(1);
  });

  it("keeps an entry that changed again while its write was in flight", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER, wordStatus: { "ja:kissaten": "learning" as const } }));
    apply({ ...studied({ ownerId: USER }) });
    fake.resume(USER);
    const engine = track(await launch(fake));
    fake.hold("POST user_words");
    void engine.flush();
    await new Promise((resolve) => setTimeout(resolve, 10));
    apply({ ...local(), wordStatus: { ...local().wordStatus, "ja:kissaten": "mastered" } });
    fake.release("POST user_words");
    await engine.idle();
    expect(local().outbox[USER]?.wordStatus?.upsert.map((entry) => entry.key)).toContain("ja:kissaten");
    await engine.flush();
    expect(local().outbox[USER]).toBeUndefined();
    expect(fake.db(USER).words.find((row) => row.word_id === "kissaten")?.status).toBe("mastered");
  });

  it("refuses to sign out of an account with unsynced work when the copy cannot be saved", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER, library: [] }));
    apply({ ...studied({ ownerId: USER }), outbox: { [USER]: { library: { upsert: [{ key: TEXT_COFFEE, rev: 1 }], remove: [] } } } });
    fake.resume(USER);
    fake.fail("POST texts");
    const engine = track(await launch(fake));
    expect(local().outbox[USER]?.library?.upsert).toHaveLength(1);
    const realStorage = globalThis.localStorage;
    globalThis.localStorage = { getItem: () => "{}", setItem: () => { throw new Error("QuotaExceededError"); } } as unknown as Storage;
    try {
      await fake.signOut();
      await engine.idle();
      expect(local().ownerId).toBe(USER);
      expect(local().library).toHaveLength(1);
      expect(engine.status().phase).toBe("offline");
    } finally {
      globalThis.localStorage = realStorage;
    }
  });

  it("never stores guest work under an account or the other way round", () => {
    expect(GUEST_OWNER).toBe("guest");
    expect(local().outbox).toEqual({});
  });
});

describe("progress conflicts and confirmations (review round 3)", () => {
  async function startOwner() {
    const state = studied({ ownerId: USER });
    apply(state);
    seedCloud(fake, USER, state);
    fake.resume(USER);
    return track(await launch(fake));
  }

  it("adopts newer cloud rows on foreground without an idle write, even with remote metadata", async () => {
    const engine = await startOwner();
    const db = fake.db(USER);
    Object.assign(db.langs[0], { theme_no: 12, daily_new_limit: 15, added_at: "yesterday" });
    for (const row of db.words) Object.assign(row, { status: "mastered", marked_known: true, updated_at: "today" });
    db.mnemonics.push({ language: "ja", word_id: "mise", text: "new", user_id: USER });
    await engine.retryNow();
    db.mnemonics[0].text = "newer";
    await engine.retryNow();
    expect(local().langs[0]).toMatchObject({ theme: 12, dailyLimit: 15 });
    expect(Object.values(local().wordStatus)).toEqual(Array(5).fill("mastered"));
    expect(local().userMnemonics["ja:mise"]).toBe("newer");
    expect(fake.writes()).toEqual([]);
  });

  it("merges pending edits with concurrent advancement and preserves unchanged preferences", async () => {
    const engine = await startOwner();
    local().set({ langs: [{ ...local().langs[0], mode: "light" }], silent: true });
    local().setWordStatus("ja", "mise", "new");
    local().markDone("C", 1, "ja");
    const db = fake.db(USER);
    Object.assign(db.langs[0], { theme_no: 12, daily_new_limit: 15 });
    Object.assign(db.profile!, { display_name: "other device" });
    Object.assign(db.words.find((r) => r.word_id === "mise")!, { status: "mastered", marked_known: true });
    Object.assign(db.activity[0], { minutes: 20 });
    await engine.flush();
    expect(db.langs[0]).toMatchObject({ theme_no: 12, daily_new_limit: 15, mode: "light" });
    expect(local().langs[0]).toMatchObject({ theme: 12, dailyLimit: 15, mode: "light" });
    expect(db.profile).toMatchObject({ display_name: "other device", silent_default: true });
    expect(local().wordStatus["ja:mise"]).toBe("mastered");
    expect(minutes()).toBe(20);
    expect(db.activity[0]).toMatchObject({ minutes: 20, kinds: ["A", "B", "C"] });
    expect(local().outbox[USER]).toBeUndefined();
  });

  it.each(["GET user_cards", "PATCH user_cards"])("keeps the repeat rating during %s", async (label) => {
    const engine = await startOwner();
    fake.hold(label);
    rate("chikaku", "R2", Rating.Again, T0 + 1000);
    const pending = engine.flush();
    await vi.waitFor(() => expect(fake.state.held.get(label)).toHaveLength(1));
    fake.cloudRates(USER, "chikaku", "R2", new Date(T0 + 2000).toISOString(), new Date(T0 + 5000).toISOString(), 2);
    const repeat = rate("chikaku", "R2", Rating.Good, T0 + 3000);
    fake.release(label);
    await pending;
    expect(lastReview("chikaku", "R2")).toBe(T0 + 3000);
    const winner = cloudCard("chikaku", "R2")!.fsrs_state;
    expect(winner.reps).toBe(3);
    expect(new Date(winner.due!).getTime()).toBe(repeat.card.due.getTime());
    expect(fake.db(USER).review_logs.map((row) => row.rating)).toEqual([Rating.Again, Rating.Good]);
    expect(local().outbox[USER]).toBeUndefined();
  });

  it("re-reads on an update conflict before acknowledging, even without the SQL trigger", async () => {
    const engine = await startOwner();
    rate("chikaku", "R2", Rating.Good, T0 + 60_000);
    fake.hold("PATCH user_cards");
    const flight = engine.flush();
    await vi.waitFor(() => expect(fake.state.held.get("PATCH user_cards")).toHaveLength(1));
    fake.cloudRates(USER, "chikaku", "R2", new Date(T0 - 120_000).toISOString(), new Date(T0 + 86_400_000).toISOString(), 3);
    fake.release("PATCH user_cards");
    await flight;
    expect(lastReview("chikaku", "R2")).toBe(T0 - 120_000);
    expect(cloudCard("chikaku", "R2")?.fsrs_state.reps).toBe(3);
    expect(local().outbox[USER]).toBeUndefined();
  });

  it("does not overwrite a concurrent first insert and adopts the winner", async () => {
    const engine = await startOwner();
    rate("neko", "R1", Rating.Good, T0);
    fake.hold("POST user_cards");
    const flight = engine.flush();
    await vi.waitFor(() => expect(fake.state.held.get("POST user_cards")).toHaveLength(1));
    fake.cloudRates(USER, "neko", "R1", new Date(T0 + 1).toISOString(), new Date(T0 + 60_000).toISOString(), 2);
    fake.release("POST user_cards");
    await flight;
    expect(lastReview("neko", "R1")).toBe(T0 + 1);
    expect(cloudCard("neko", "R1")?.fsrs_state.reps).toBe(2);
    expect(local().outbox[USER]).toBeUndefined();
  });

  it("never reuploads a clean deleted card, sends a destructive deletion or resets a rated card", async () => {
    const engine = await startOwner();
    fake.db(USER).cards.shift();
    await engine.retryNow();
    expect(local().cards).toHaveLength(4);
    expect(fake.writes("user_cards")).toHaveLength(0);
    local().set({ cards: local().cards.filter((c) => c.wordId !== "mise") });
    fake.cloudRates(USER, "mise", "K", new Date(T0 + 1).toISOString(), new Date(T0 + 60_000).toISOString(), 8);
    await engine.flush();
    expect(lastReview("mise", "K")).toBe(T0 + 1);
    local().set({ cards: local().cards.map((c) => c.wordId === "mise" ?
      { ...c, card: { ...c.card, last_review: undefined, reps: 0 } } : c) });
    await engine.flush();
    expect(lastReview("mise", "K")).toBe(T0 + 1);
    expect(cloudCard("mise", "K")?.fsrs_state.reps).toBe(8);
    expect(fake.writes("user_cards")).toHaveLength(0);
    expect(local().outbox[USER]).toBeUndefined();
  });

  it("does not replay a sign-out snapshot after it has been restored and synced", async () => {
    const engine = await startOwner();
    fake.fail("POST review_logs", "PATCH user_cards");
    rate("mise", "K", Rating.Good, T0 + 1000);
    await engine.flush();
    await fake.signOut();
    fake.repair();
    await fake.signIn(USER);
    await engine.idle();
    expect(loadOwnerSnapshot(USER)).toBeNull();
    await fake.signOut();
    await fake.signIn(USER);
    await engine.idle();
    expect(fake.db(USER).review_logs).toHaveLength(1);
  });
});

describe("backup and preference intent", () => {
  it("keeps imported guest progress even when the account settings already match", async () => {
    const guest = studied();
    apply(guest);
    seedCloud(fake, USER, { ...guest, library: [], cards: [], wordStatus: {} });
    const engine = track(await launch(fake));
    await fake.signIn(USER);
    await engine.idle();
    expect(local().settingsChoice).toBe(false);
    expect(loadOwnerSnapshot(GUEST_OWNER)?.state.library).toHaveLength(1);
    await fake.signOut();
    await fake.signIn(USER);
    await engine.idle();
    expect(loadOwnerSnapshot(GUEST_OWNER)?.state.library).toHaveLength(1);
  });

  it("sends a preference toggled back while the first write was in flight", async () => {
    const owner = studied({ ownerId: USER });
    seedCloud(fake, USER, owner);
    apply(owner);
    fake.resume(USER);
    const engine = track(await launch(fake));
    fake.hold("PATCH profiles", "PATCH user_languages");
    local().set({ silent: true, langs: [{ ...owner.langs[0], dailyLimit: 15 }] });
    const flight = engine.flush();
    await vi.waitFor(() => expect(fake.state.held.get("PATCH user_languages")).toHaveLength(1));
    local().set({ silent: false, langs: owner.langs });
    fake.release("PATCH profiles", "PATCH user_languages");
    await flight;
    expect(fake.db(USER).profile?.silent_default).toBe(false);
    expect(fake.db(USER).langs[0].daily_new_limit).toBe(10);
    expect(local().outbox[USER]).toBeUndefined();
  });
});

describe("upgrading signed-in main storage", () => {
  async function hydrateV0(state: ReturnType<typeof studied>, hasJournal = false) {
    const blob = JSON.parse(JSON.stringify(state));
    delete blob.legacyUnjournaled;
    if (!hasJournal) {
      delete blob.deviceId;
      delete blob.outbox;
      for (const row of [...blob.cards, ...blob.library]) {
        delete row.rev;
        delete row.dev;
      }
    }
    localStorage.setItem("lingloom-v1", JSON.stringify({ version: 0, state: blob }));
    await useApp.persist.rehydrate();
  }

  const ahead = () => {
    const device = studied({ ownerId: USER });
    device.cards.push(card("neko", "R1"));
    device.wordStatus["ja:neko"] = "learning";
    device.wordStatus["ja:mise"] = "mastered";
    device.langs[0].theme = 9;
    device.doneByDate[DAY].minutes = 25;
    device.doneByDate[DAY].minutesByLang = { ja: 25 };
    return device;
  };

  it("imports the extra card, word, mastery, theme and 15 minutes once, then honors cloud absence", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER, displayName: "Account", anchor: 15 }));
    await hydrateV0(ahead());
    fake.resume(USER);
    const engine = track(await launch(fake));
    const cloud = fake.db(USER);
    expect(local().cards).toHaveLength(6);
    expect(cloud.cards).toHaveLength(6);
    expect(local().wordStatus["ja:neko"]).toBe("learning");
    expect(cloud.words).toHaveLength(6);
    expect(cloud.words.find((row) => row.word_id === "mise")?.status).toBe("mastered");
    expect([minutes(), cloud.activity[0].minutes]).toEqual([25, 25]);
    expect([local().langs[0].theme, cloud.langs[0].theme_no]).toEqual([9, 9]);
    expect(local()).toMatchObject({ displayName: "Account", anchor: 15, outbox: {}, legacyUnjournaled: false });
    expect(JSON.parse(localStorage.getItem("lingloom-v1")!).version).toBe(1);

    engine.stop();
    cloud.cards = cloud.cards.filter((row) => row.word_id !== "neko");
    cloud.words = cloud.words.filter((row) => row.word_id !== "neko");
    fake.state.log.length = 0;
    await useApp.persist.rehydrate();
    track(await launch(fake));
    expect(local().cards).toHaveLength(5);
    expect(local().wordStatus["ja:neko"]).toBeUndefined();
    expect(fake.writes()).toHaveLength(0);
  });

  it("does not write over an account that is already ahead", async () => {
    const cloud = ahead();
    cloud.langs[0].dailyLimit = 15;
    seedCloud(fake, USER, cloud);
    await hydrateV0(studied({ ownerId: USER }));
    fake.resume(USER);
    track(await launch(fake));
    expect(local().cards).toHaveLength(6);
    expect(local().wordStatus["ja:mise"]).toBe("mastered");
    expect(local().langs[0]).toMatchObject({ theme: 9, dailyLimit: 15 });
    expect(minutes()).toBe(25);
    expect(fake.writes()).toHaveLength(0);
  });

  it("recognizes a clean pre-version PR device by its device id", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER }));
    await hydrateV0(ahead(), true);
    fake.resume(USER);
    track(await launch(fake));
    expect(local().cards).toHaveLength(5);
    expect(local().wordStatus["ja:neko"]).toBeUndefined();
    expect(minutes()).toBe(10);
    expect(fake.writes()).toHaveLength(0);
  });

  it("keeps an unimported owner through a failed pull, restart, sign-out and different account", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER }));
    await hydrateV0(ahead());
    fake.resume(USER);
    fake.fail("GET profiles");
    const first = track(await launch(fake));
    first.stop();
    await useApp.persist.rehydrate();
    const engine = track(await launch(fake));
    await fake.signOut();
    fake.repair();
    await fake.signIn(OTHER);
    await engine.idle();
    expect(fake.db(OTHER).cards).toHaveLength(0);
    expect(local().ownerId).toBe(OTHER);
    await fake.signIn(USER);
    await engine.idle();
    expect(fake.db(USER).cards).toHaveLength(6);
    expect(fake.db(USER).activity[0].minutes).toBe(25);
    expect(local().outbox[USER]).toBeUndefined();
  });

  it("converts the import to durable exact-key retries when the first writes fail", async () => {
    seedCloud(fake, USER, studied({ ownerId: USER }));
    await hydrateV0(ahead());
    fake.resume(USER);
    fake.fail("POST user_cards", "POST user_words", "PATCH daily_activity");
    const engine = track(await launch(fake));
    expect(local().outbox[USER]?.cards?.upsert.map((e) => e.key)).toEqual(["ja:neko:R1"]);
    expect(local().legacyUnjournaled).toBe(false);
    engine.stop();
    await useApp.persist.rehydrate();
    fake.repair();
    track(await launch(fake));
    expect(fake.db(USER).cards).toHaveLength(6);
    expect(fake.db(USER).words).toHaveLength(6);
    expect(fake.db(USER).activity[0].minutes).toBe(25);
    expect(local().outbox[USER]).toBeUndefined();
  });
});
