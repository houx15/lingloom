import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const rls = url && anonKey && serviceRoleKey ? describe : describe.skip;
type TestRow = Record<string, unknown>;
type TestTable = { Row: TestRow; Insert: TestRow; Update: TestRow; Relationships: [] };
type TestDatabase = {
  public: {
    Tables: Record<string, TestTable>;
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
type Client = SupabaseClient<TestDatabase, "public">;
type RlsResult = { data: unknown[] | null; error: { code?: string } | null };

function makeClient(key: string): Client {
  return createClient<TestDatabase>(url!, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function expectNoVisibleRows(request: PromiseLike<RlsResult>) {
  const { data, error } = await request;
  if (error) expect(error.code).toBe("42501");
  else expect(data ?? []).toHaveLength(0);
}

rls("Supabase row-level security", () => {
  const timestamp = Date.now();
  const emailA = `rls-a-${timestamp}@example.com`;
  const emailB = `rls-b-${timestamp}@example.com`;
  const testCredential = randomUUID();
  let admin: Client;
  let userA: Client;
  let userB: Client;
  let anon: Client;
  let userAId: string | undefined;
  let userBId: string | undefined;
  let textAId: string | undefined;
  let textBId: string | undefined;

  beforeAll(async () => {
    admin = makeClient(serviceRoleKey!);
    anon = makeClient(anonKey!);
    const createdA = await admin.auth.admin.createUser({ email: emailA, password: testCredential, email_confirm: true });
    if (createdA.error || !createdA.data.user) throw createdA.error ?? new Error("Could not create test user A");
    userAId = createdA.data.user.id;
    const createdB = await admin.auth.admin.createUser({ email: emailB, password: testCredential, email_confirm: true });
    if (createdB.error || !createdB.data.user) throw createdB.error ?? new Error("Could not create test user B");
    userBId = createdB.data.user.id;

    userA = makeClient(anonKey!);
    userB = makeClient(anonKey!);
    const signedA = await userA.auth.signInWithPassword({ email: emailA, password: testCredential });
    if (signedA.error) throw signedA.error;
    const signedB = await userB.auth.signInWithPassword({ email: emailB, password: testCredential });
    if (signedB.error) throw signedB.error;

    const language = await userA.from("user_languages").insert({
      user_id: userAId,
      language: "ja",
      mode: "main",
      daily_new_limit: 10,
      theme_no: 1,
    });
    if (language.error) throw language.error;
    const progress = await userA.from("theme_progress").insert({
      user_id: userAId,
      language: "ja",
      theme_no: 1,
      status: "active",
    });
    if (progress.error) throw progress.error;
    const word = await userA.from("user_words").insert({
      user_id: userAId,
      language: "ja",
      word_id: "rls-test-word",
      status: "learning",
    });
    if (word.error) throw word.error;
    const customWord = await userA.from("custom_words").insert({
      user_id: userAId,
      language: "ja",
      surface: "rls-test-surface",
      gloss: "test gloss",
    });
    if (customWord.error) throw customWord.error;
    const card = await userA.from("user_cards").insert({
      user_id: userAId,
      language: "ja",
      word_id: "rls-test-word",
      card_type: "R1",
      fsrs_state: {},
      due_at: new Date().toISOString(),
    }).select("id").single();
    if (card.error || !card.data) throw card.error ?? new Error("Could not insert test card");
    const reviewLog = await userA.from("review_logs").insert({
      user_id: userAId,
      language: "ja",
      card_id: card.data.id,
      card_type: "R1",
      target_id: "rls-test-word",
      rating: 3,
    });
    if (reviewLog.error) throw reviewLog.error;
    const mnemonic = await userA.from("user_mnemonics").insert({
      user_id: userAId,
      language: "ja",
      word_id: "rls-test-word",
      text: "test mnemonic",
    });
    if (mnemonic.error) throw mnemonic.error;
    const textA = await userA.from("texts").insert({
      user_id: userAId,
      language: "ja",
      theme_no: 1,
      topic: "rls test",
      sample_text_id: "rls-test",
      saved_at: new Date().toISOString(),
    }).select("id").single();
    if (textA.error || !textA.data) throw textA.error ?? new Error("Could not insert test text");
    textAId = String(textA.data.id);
    const sentence = await userA.from("text_sentences").insert({
      text_id: textAId,
      idx: 0,
      original: "test sentence",
      translation: { zh: "测试句子", en: "test sentence" },
      tokens: [],
    });
    if (sentence.error) throw sentence.error;
    const snapshot = await userA.from("text_new_word_snapshot").insert({
      text_id: textAId,
      word_id: "rls-test-word",
    });
    if (snapshot.error) throw snapshot.error;
    const output = await userA.from("outputs").insert({ user_id: userAId, language: "ja", input: "test output" });
    if (output.error) throw output.error;
    const session = await userA.from("sessions").insert({ user_id: userAId, language: "ja", type: "A", state: {} });
    if (session.error) throw session.error;
    const activity = await userA.from("daily_activity").insert({
      user_id: userAId,
      date: new Date().toISOString().slice(0, 10),
      language: "ja",
      kinds: ["A"],
      minutes: 1,
      sessions: 1,
    });
    if (activity.error) throw activity.error;
    const feedback = await userA.from("feedback").insert({
      user_id: userAId,
      target_type: "text",
      target_id: "rls-test",
      rating: "up",
      flag: false,
    });
    if (feedback.error) throw feedback.error;
    const event = await userA.from("events").insert({ user_id: userAId, name: "rls-test", props: {} });
    if (event.error) throw event.error;

    const textB = await userB.from("texts").insert({
      user_id: userBId,
      language: "ja",
      theme_no: 1,
      topic: "rls test b",
      sample_text_id: "rls-test-b",
    }).select("id").single();
    if (textB.error || !textB.data) throw textB.error ?? new Error("Could not insert test text B");
    textBId = String(textB.data.id);
  }, 90000);

  afterAll(async () => {
    if (!admin) return;
    if (userAId) {
      const { error } = await admin.auth.admin.deleteUser(userAId);
      if (error) throw error;
    }
    if (userBId) {
      const { error } = await admin.auth.admin.deleteUser(userBId);
      if (error) throw error;
    }
    for (const userId of [userAId, userBId].filter((id): id is string => !!id)) {
      const tables = [
        admin.from("profiles").select("*").eq("user_id", userId),
        admin.from("user_languages").select("*").eq("user_id", userId),
        admin.from("theme_progress").select("*").eq("user_id", userId),
        admin.from("user_words").select("*").eq("user_id", userId),
        admin.from("custom_words").select("*").eq("user_id", userId),
        admin.from("user_cards").select("*").eq("user_id", userId),
        admin.from("review_logs").select("*").eq("user_id", userId),
        admin.from("user_mnemonics").select("*").eq("user_id", userId),
        admin.from("texts").select("*").eq("user_id", userId),
        admin.from("outputs").select("*").eq("user_id", userId),
        admin.from("sessions").select("*").eq("user_id", userId),
        admin.from("daily_activity").select("*").eq("user_id", userId),
        admin.from("feedback").select("*").eq("user_id", userId),
        admin.from("events").select("*").eq("user_id", userId),
      ];
      const results = await Promise.all(tables);
      for (const result of results) {
        if (result.error) throw result.error;
        expect(result.data ?? []).toHaveLength(0);
      }
    }
    const textIds = [textAId, textBId].filter((id): id is string => !!id);
    if (textIds.length) {
      const [sentences, snapshots] = await Promise.all([
        admin.from("text_sentences").select("*").in("text_id", textIds),
        admin.from("text_new_word_snapshot").select("*").in("text_id", textIds),
      ]);
      if (sentences.error) throw sentences.error;
      if (snapshots.error) throw snapshots.error;
      expect(sentences.data ?? []).toHaveLength(0);
      expect(snapshots.data ?? []).toHaveLength(0);
    }
  }, 90000);

  it("creates one row in each user-owned table and enforces ownership", async () => {
    const userTables = [
      userA.from("profiles").select("*").eq("user_id", userAId!),
      userA.from("user_languages").select("*").eq("user_id", userAId!),
      userA.from("theme_progress").select("*").eq("user_id", userAId!),
      userA.from("user_words").select("*").eq("user_id", userAId!),
      userA.from("custom_words").select("*").eq("user_id", userAId!),
      userA.from("user_cards").select("*").eq("user_id", userAId!),
      userA.from("review_logs").select("*").eq("user_id", userAId!),
      userA.from("user_mnemonics").select("*").eq("user_id", userAId!),
      userA.from("texts").select("*").eq("user_id", userAId!),
      userA.from("outputs").select("*").eq("user_id", userAId!),
      userA.from("sessions").select("*").eq("user_id", userAId!),
      userA.from("daily_activity").select("*").eq("user_id", userAId!),
      userA.from("feedback").select("*").eq("user_id", userAId!),
      userA.from("text_sentences").select("*").eq("text_id", textAId!),
      userA.from("text_new_word_snapshot").select("*").eq("text_id", textAId!),
    ];
    const owned = await Promise.all(userTables);
    const tableNames = [
      "profiles", "user_languages", "theme_progress", "user_words", "custom_words", "user_cards", "review_logs",
      "user_mnemonics", "texts", "outputs", "sessions", "daily_activity", "feedback", "text_sentences",
      "text_new_word_snapshot",
    ];
    for (const [index, result] of owned.entries()) {
      expect(result.error, `A cannot read its ${tableNames[index]} row`).toBeNull();
      expect(result.data ?? [], `A should have one ${tableNames[index]} row`).toHaveLength(1);
    }

    const otherUserReads = [
      userB.from("profiles").select("*").eq("user_id", userAId!),
      userB.from("user_languages").select("*").eq("user_id", userAId!),
      userB.from("theme_progress").select("*").eq("user_id", userAId!),
      userB.from("user_words").select("*").eq("user_id", userAId!),
      userB.from("custom_words").select("*").eq("user_id", userAId!),
      userB.from("user_cards").select("*").eq("user_id", userAId!),
      userB.from("review_logs").select("*").eq("user_id", userAId!),
      userB.from("user_mnemonics").select("*").eq("user_id", userAId!),
      userB.from("texts").select("*").eq("user_id", userAId!),
      userB.from("outputs").select("*").eq("user_id", userAId!),
      userB.from("sessions").select("*").eq("user_id", userAId!),
      userB.from("daily_activity").select("*").eq("user_id", userAId!),
      userB.from("feedback").select("*").eq("user_id", userAId!),
      userB.from("events").select("*").eq("user_id", userAId!),
      userB.from("text_sentences").select("*").eq("text_id", textAId!),
      userB.from("text_new_word_snapshot").select("*").eq("text_id", textAId!),
    ];
    for (const request of otherUserReads) await expectNoVisibleRows(request);

    const anonReads = [
      anon.from("profiles").select("*"),
      anon.from("user_languages").select("*"),
      anon.from("theme_progress").select("*"),
      anon.from("user_words").select("*"),
      anon.from("custom_words").select("*"),
      anon.from("user_cards").select("*"),
      anon.from("review_logs").select("*"),
      anon.from("user_mnemonics").select("*"),
      anon.from("texts").select("*"),
      anon.from("outputs").select("*"),
      anon.from("sessions").select("*"),
      anon.from("daily_activity").select("*"),
      anon.from("feedback").select("*"),
      anon.from("events").select("*"),
      anon.from("text_sentences").select("*"),
      anon.from("text_new_word_snapshot").select("*"),
    ];
    for (const request of anonReads) await expectNoVisibleRows(request);

    const mutations = [
      userB.from("profiles").update({ display_name: "other" }).eq("user_id", userAId!).select("*"),
      userB.from("user_languages").update({ mode: "light" }).eq("user_id", userAId!).eq("language", "ja").select("*"),
      userB.from("theme_progress").update({ status: "done" }).eq("user_id", userAId!).eq("language", "ja").select("*"),
      userB.from("user_words").update({ status: "mastered" }).eq("user_id", userAId!).eq("word_id", "rls-test-word").select("*"),
      userB.from("custom_words").update({ gloss: "other" }).eq("user_id", userAId!).select("*"),
      userB.from("user_cards").update({ lapses: 9 }).eq("user_id", userAId!).select("*"),
      userB.from("review_logs").update({ rating: 4 }).eq("user_id", userAId!).select("*"),
      userB.from("user_mnemonics").update({ text: "other" }).eq("user_id", userAId!).select("*"),
      userB.from("texts").update({ topic: "other" }).eq("user_id", userAId!).select("*"),
      userB.from("outputs").update({ input: "other" }).eq("user_id", userAId!).select("*"),
      userB.from("sessions").update({ state: { other: true } }).eq("user_id", userAId!).select("*"),
      userB.from("daily_activity").update({ minutes: 9 }).eq("user_id", userAId!).select("*"),
      userB.from("feedback").update({ note: "other" }).eq("user_id", userAId!).select("*"),
      userB.from("events").update({ props: { other: true } }).eq("user_id", userAId!).select("*"),
      userB.from("text_sentences").update({ original: "other" }).eq("text_id", textAId!).select("*"),
      userB.from("text_new_word_snapshot").update({ word_id: "other" }).eq("text_id", textAId!).select("*"),
    ];
    for (const request of mutations) await expectNoVisibleRows(request);

    const deletions = [
      userB.from("profiles").delete().eq("user_id", userAId!).select("*"),
      userB.from("user_languages").delete().eq("user_id", userAId!).select("*"),
      userB.from("theme_progress").delete().eq("user_id", userAId!).select("*"),
      userB.from("user_words").delete().eq("user_id", userAId!).select("*"),
      userB.from("custom_words").delete().eq("user_id", userAId!).select("*"),
      userB.from("user_cards").delete().eq("user_id", userAId!).select("*"),
      userB.from("review_logs").delete().eq("user_id", userAId!).select("*"),
      userB.from("user_mnemonics").delete().eq("user_id", userAId!).select("*"),
      userB.from("texts").delete().eq("user_id", userAId!).select("*"),
      userB.from("outputs").delete().eq("user_id", userAId!).select("*"),
      userB.from("sessions").delete().eq("user_id", userAId!).select("*"),
      userB.from("daily_activity").delete().eq("user_id", userAId!).select("*"),
      userB.from("feedback").delete().eq("user_id", userAId!).select("*"),
      userB.from("events").delete().eq("user_id", userAId!).select("*"),
      userB.from("text_sentences").delete().eq("text_id", textAId!).select("*"),
      userB.from("text_new_word_snapshot").delete().eq("text_id", textAId!).select("*"),
    ];
    for (const request of deletions) await expectNoVisibleRows(request);

    const forgedInsert = await userB.from("user_words").insert({
      user_id: userAId,
      language: "ja",
      word_id: "rls-forged",
      status: "learning",
    });
    expect(forgedInsert.error).not.toBeNull();
    const roleUpdate = await userA.from("profiles").update({ role: "admin" }).eq("user_id", userAId!).select("*");
    expect(roleUpdate.error).not.toBeNull();
    expect(roleUpdate.error?.message).toContain("role can only be changed");

    const anonDelete = await anon.rpc("delete_my_account");
    expect(anonDelete.error).not.toBeNull();
    const deletedUserId = userAId!;
    const deleteResult = await userA.rpc("delete_my_account");
    expect(deleteResult.error).toBeNull();
    const deletedUser = await admin.auth.admin.getUserById(deletedUserId);
    expect(deletedUser.error).not.toBeNull();
    expect(deletedUser.data.user).toBeNull();
    const remainingRows = await Promise.all([
      admin.from("profiles").select("*").eq("user_id", deletedUserId),
      admin.from("user_languages").select("*").eq("user_id", deletedUserId),
      admin.from("theme_progress").select("*").eq("user_id", deletedUserId),
      admin.from("user_words").select("*").eq("user_id", deletedUserId),
      admin.from("custom_words").select("*").eq("user_id", deletedUserId),
      admin.from("user_cards").select("*").eq("user_id", deletedUserId),
      admin.from("review_logs").select("*").eq("user_id", deletedUserId),
      admin.from("user_mnemonics").select("*").eq("user_id", deletedUserId),
      admin.from("texts").select("*").eq("user_id", deletedUserId),
      admin.from("outputs").select("*").eq("user_id", deletedUserId),
      admin.from("sessions").select("*").eq("user_id", deletedUserId),
      admin.from("daily_activity").select("*").eq("user_id", deletedUserId),
      admin.from("feedback").select("*").eq("user_id", deletedUserId),
      admin.from("events").select("*").eq("user_id", deletedUserId),
      admin.from("text_sentences").select("*").eq("text_id", textAId!),
      admin.from("text_new_word_snapshot").select("*").eq("text_id", textAId!),
    ]);
    for (const result of remainingRows) {
      if (result.error) throw result.error;
      expect(result.data ?? []).toHaveLength(0);
    }
    userAId = undefined;
  });
});
