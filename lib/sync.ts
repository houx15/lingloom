"use client";
import type { Card, Grade } from "./core/fsrs";
import type { LangCode, WordStatus } from "./types";
import { useApp, type AppState, type CustomWord, type DoneByDate, type LibraryEntry, type StoredCard } from "./store";
import { supabase } from "./supabase";
import { consumeLoginIntent } from "./loginIntent";
import { shouldResetLocal } from "./syncPolicy";
import { newId } from "./id";

export type SyncSlice = "profile" | "langs" | "wordStatus" | "cards" | "userMnemonics" | "customWords" | "library" | "doneByDate";
export type SyncState = ReturnType<typeof useApp.getState>;
export const SYNC_ERROR_EVENT = "lingloom:sync-error";

const ALL_SLICES: SyncSlice[] = ["profile", "langs", "wordStatus", "cards", "userMnemonics", "customWords", "library", "doneByDate"];
const PROFILE_KEYS: (keyof AppState)[] = [
  "displayName", "uiLang", "onboarded", "activeLang", "pinnedLang", "anchor", "sessionsPerDay", "silent",
  "autoAdjust", "reminder", "reminderTime", "furigana", "showStress", "showSilent", "showGender", "fontScale",
  "recentTopics", "tipsSeen",
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type ProfileRow = {
  display_name: string;
  ui_language: "zh" | "en";
  onboarded: boolean;
  active_language: LangCode;
  pinned_language: LangCode | null;
  anchor_minutes: number;
  sessions_per_day: number;
  silent_default: boolean;
  auto_adjust: boolean;
  reminder: boolean;
  reminder_time: string;
  furigana: "all" | "new" | "none";
  show_stress: boolean;
  show_silent: boolean;
  show_gender: boolean;
  font_scale: number;
  recent_topics: string[];
  tips_seen: Record<string, boolean>;
};

type RemoteSnapshot = {
  profile: ProfileRow | null;
  langs: Record<string, unknown>[];
  words: Record<string, unknown>[];
  cards: Record<string, unknown>[];
  mnemonics: Record<string, unknown>[];
  customWords: Record<string, unknown>[];
  texts: Record<string, unknown>[];
  activity: Record<string, unknown>[];
};

const changed = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);

export function diffRowsByKey<T, K>(current: readonly T[], previous: readonly T[], getKey: (row: T) => K, full = false) {
  const previousValues = new Map(previous.map((row) => [getKey(row), JSON.stringify(row)]));
  const currentKeys = new Set(current.map(getKey));
  return {
    upsert: current.filter((row) => full || previousValues.get(getKey(row)) !== JSON.stringify(row)),
    removed: [...previousValues.keys()].filter((key) => !currentKeys.has(key)),
  };
}

export function changedSyncSlices(previous: SyncState, next: SyncState): Set<SyncSlice> {
  const slices = new Set<SyncSlice>();
  if (PROFILE_KEYS.some((key) => changed(previous[key], next[key]))) slices.add("profile");
  for (const key of ["langs", "wordStatus", "cards", "userMnemonics", "customWords", "library", "doneByDate"] as const) {
    if (changed(previous[key], next[key])) slices.add(key);
  }
  return slices;
}

function reviveCard(value: unknown): Card {
  const card = value as Record<string, unknown>;
  return {
    ...card,
    due: new Date(card.due as string | number | Date),
    last_review: card.last_review ? new Date(card.last_review as string | number | Date) : undefined,
  } as Card;
}

function storedCardKey(lang: LangCode, type: StoredCard["type"], wordId: string) {
  return `${lang}:${type}:${wordId}`;
}

export function activityFromRows(rows: Record<string, unknown>[]) {
  const result: Record<string, DoneByDate> = {};
  for (const row of rows) {
    const date = String(row.date);
    const lang = row.language as LangCode;
    const kinds = (row.kinds as string[] | null) ?? [];
    const existing = result[date] ?? { minutes: 0, minutesByLang: {} };
    for (const kind of ["A", "B", "C"] as const) {
      if (kinds.includes(kind)) {
        const langs = existing[kind] ?? [];
        existing[kind] = langs.includes(lang) ? langs : [...langs, lang];
      }
    }
    existing.minutes = (existing.minutes ?? 0) + Number(row.minutes ?? 0);
    existing.minutesByLang = { ...existing.minutesByLang, [lang]: Number(row.minutes ?? 0) };
    const reviews = Number(row.reviews ?? 0);
    const reviewsOk = Number(row.reviews_ok ?? 0);
    const newWords = Number(row.new_words ?? 0);
    if (reviews > 0) existing.reviewsByLang = { ...existing.reviewsByLang, [lang]: reviews };
    if (reviewsOk > 0) existing.reviewsOkByLang = { ...existing.reviewsOkByLang, [lang]: reviewsOk };
    if (newWords > 0) existing.newWordsByLang = { ...existing.newWordsByLang, [lang]: newWords };
    result[date] = existing;
  }
  return result;
}

export function mergeLocalChatCounts(
  remote: Record<string, DoneByDate>,
  local: Record<string, DoneByDate>,
) {
  const merged = { ...remote };
  for (const [date, day] of Object.entries(local)) {
    if (!day.chatsByLang) continue;
    merged[date] = {
      ...(merged[date] ?? {}),
      chatsByLang: { ...merged[date]?.chatsByLang, ...day.chatsByLang },
    };
  }
  return merged;
}

function localFromRemote(
  userId: string,
  snapshot: RemoteSnapshot,
  localDoneByDate: Record<string, DoneByDate>,
) {
  const profile = snapshot.profile;
  if (!profile) throw new Error("Supabase profile is missing");
  const langs = snapshot.langs.map((row) => ({
    code: row.language as LangCode,
    mode: row.mode as "main" | "light",
    dailyLimit: Number(row.daily_new_limit),
    theme: Number(row.theme_no),
    accent: row.accent_pref as "latam" | "spain" | undefined,
  }));
  const customWords: CustomWord[] = snapshot.customWords.map((row) => ({
    id: String(row.id),
    lang: row.language as LangCode,
    s: String(row.surface),
    gloss: row.gloss == null ? undefined : String(row.gloss),
    ...(row.origin === "manual" || row.origin === "generated" ? { origin: row.origin } : {}),
    addedAt: new Date(String(row.created_at)).getTime(),
  }));
  const wordStatus: Record<string, WordStatus> = {};
  for (const row of snapshot.words) {
    const lang = row.language as LangCode;
    const rowWordId = String(row.word_id);
    const customWord = customWords.find((word) => word.lang === lang && word.id === rowWordId);
    const wordId = customWord?.sourceWordId ?? customWord?.lemma ?? customWord?.s ?? rowWordId;
    if (customWord && !customWord.sourceWordId) customWord.sourceWordId = wordId;
    wordStatus[`${lang}:${wordId}`] = row.status as WordStatus;
  }
  const cards: StoredCard[] = snapshot.cards.map((row) => {
    const lang = row.language as LangCode;
    const type = row.card_type as StoredCard["type"];
    const wordId = String(row.word_id);
    return {
      id: storedCardKey(lang, type, wordId),
      lang,
      wordId,
      type,
      lapses: Number(row.lapses ?? 0),
      card: reviveCard(row.fsrs_state),
    };
  });
  const userMnemonics: Record<string, string> = {};
  for (const row of snapshot.mnemonics) userMnemonics[`${String(row.language)}:${String(row.word_id)}`] = String(row.text);
  const library: LibraryEntry[] = snapshot.texts
    .filter((row) => row.saved_at != null && row.sample_text_id != null)
    .map((row) => ({
      id: String(row.id),
      textId: String(row.sample_text_id),
      lang: row.language as LangCode,
      topic: String(row.topic),
      date: String(row.saved_at).slice(0, 10),
      theme: Number(row.theme_no),
      newWords: Number(row.new_word_count ?? 0),
    }));
  return {
    ownerId: userId,
    onboarded: profile.onboarded,
    uiLang: profile.ui_language,
    displayName: profile.display_name,
    langs,
    activeLang: profile.active_language,
    pinnedLang: profile.pinned_language ?? undefined,
    anchor: profile.anchor_minutes as AppState["anchor"],
    sessionsPerDay: profile.sessions_per_day,
    silent: profile.silent_default,
    autoAdjust: profile.auto_adjust,
    reminder: profile.reminder,
    reminderTime: profile.reminder_time.slice(0, 5),
    furigana: profile.furigana,
    showStress: profile.show_stress,
    showSilent: profile.show_silent,
    showGender: profile.show_gender,
    fontScale: profile.font_scale,
    recentTopics: profile.recent_topics ?? [],
    tipsSeen: profile.tips_seen ?? {},
    wordStatus,
    cards,
    userMnemonics,
    customWords,
    library,
    doneByDate: mergeLocalChatCounts(activityFromRows(snapshot.activity), localDoneByDate),
  };
}

async function pullUser(userId: string): Promise<RemoteSnapshot> {
  if (!supabase) throw new Error("Supabase is not configured");
  const results = await Promise.all([
    supabase.from("profiles").select("*").eq("user_id", userId).maybeSingle(),
    supabase.from("user_languages").select("*").eq("user_id", userId),
    supabase.from("user_words").select("*").eq("user_id", userId),
    supabase.from("user_cards").select("*").eq("user_id", userId),
    supabase.from("user_mnemonics").select("*").eq("user_id", userId),
    supabase.from("custom_words").select("*").eq("user_id", userId),
    supabase.from("texts").select("*").eq("user_id", userId).not("saved_at", "is", null),
    supabase.from("daily_activity").select("*").eq("user_id", userId),
  ]);
  for (const result of results) if (result.error) throw result.error;
  const [profile, langs, words, cards, mnemonics, customWords, texts, activity] = results;
  return {
    profile: profile.data as ProfileRow | null,
    langs: (langs.data ?? []) as Record<string, unknown>[],
    words: (words.data ?? []) as Record<string, unknown>[],
    cards: (cards.data ?? []) as Record<string, unknown>[],
    mnemonics: (mnemonics.data ?? []) as Record<string, unknown>[],
    customWords: (customWords.data ?? []) as Record<string, unknown>[],
    texts: (texts.data ?? []) as Record<string, unknown>[],
    activity: (activity.data ?? []) as Record<string, unknown>[],
  };
}

function normalizedLocalIds(state: SyncState): Partial<AppState> {
  const customWords = state.customWords.map((word) => {
    if (UUID.test(word.id)) return word;
    const sourceWordId = word.sourceWordId ??
      (word.id.startsWith(`${word.lang}:`) ? word.id.slice(word.lang.length + 1) : word.id);
    return { ...word, id: newId(), sourceWordId };
  });
  const library = state.library.map((entry) => UUID.test(entry.id) ? entry : { ...entry, id: newId() });
  return {
    ...(customWords.some((word, index) => word.id !== state.customWords[index]?.id) ? { customWords } : {}),
    ...(library.some((entry, index) => entry.id !== state.library[index]?.id) ? { library } : {}),
  };
}

function profileRow(userId: string, state: SyncState) {
  return {
    user_id: userId,
    display_name: state.displayName,
    ui_language: state.uiLang,
    onboarded: state.onboarded,
    active_language: state.activeLang,
    pinned_language: state.pinnedLang ?? null,
    anchor_minutes: state.anchor,
    sessions_per_day: state.sessionsPerDay,
    silent_default: state.silent,
    auto_adjust: state.autoAdjust,
    reminder: state.reminder,
    reminder_time: state.reminderTime,
    furigana: state.furigana,
    show_stress: state.showStress,
    show_silent: state.showSilent,
    show_gender: state.showGender,
    font_scale: state.fontScale,
    recent_topics: state.recentTopics,
    tips_seen: state.tipsSeen,
  };
}

function languageRows(userId: string, langs: SyncState["langs"]) {
  return langs.map((lang) => ({
    user_id: userId,
    language: lang.code,
    mode: lang.mode,
    daily_new_limit: lang.dailyLimit,
    theme_no: lang.theme,
    accent_pref: lang.accent ?? null,
  }));
}

export function wordRows(userId: string, state: SyncState) {
  return Object.entries(state.wordStatus).flatMap(([key, status]) => {
    const [language, ...wordIdParts] = key.split(":");
    const sourceWordId = wordIdParts.join(":");
    if (!sourceWordId || !["ja", "es", "fr"].includes(language)) return [];
    const lang = language as LangCode;
    const customWord = state.customWords.find((word) =>
      word.lang === lang && word.sourceWordId === sourceWordId
    );
    const wordId = customWord?.id ?? sourceWordId;
    const lapses = state.cards
      .filter((card) => card.lang === lang && card.wordId === wordId)
      .reduce((sum, card) => sum + card.lapses, 0);
    return [{ user_id: userId, language: lang, word_id: wordId, status, marked_known: status === "mastered", lapses, source_text_id: null, source_idx: null }];
  });
}

function cardRows(userId: string, cards: StoredCard[]) {
  return cards.map((stored) => ({
    user_id: userId,
    language: stored.lang,
    word_id: stored.wordId,
    card_type: stored.type,
    fsrs_state: stored.card,
    due_at: new Date(stored.card.due).toISOString(),
    lapses: stored.lapses,
  }));
}

function mnemonicRows(userId: string, mnemonics: SyncState["userMnemonics"]) {
  return Object.entries(mnemonics).flatMap(([key, text]) => {
    const [language, ...rest] = key.split(":");
    const wordId = rest.join(":");
    if (!wordId || !["ja", "es", "fr"].includes(language)) return [];
    return [{ user_id: userId, language: language as LangCode, word_id: wordId, text, source: "self" }];
  });
}

function customWordRows(userId: string, words: CustomWord[]) {
  return words.map((word) => ({
    id: word.id,
    user_id: userId,
    language: word.lang,
    surface: word.s,
    gloss: word.gloss?.trim() || null,
    origin: word.origin ?? "manual",
    created_at: new Date(word.addedAt).toISOString(),
  }));
}

function textRows(userId: string, entries: LibraryEntry[]) {
  return entries.map((entry) => ({
    id: entry.id,
    user_id: userId,
    language: entry.lang,
    theme_no: entry.theme,
    topic: entry.topic,
    sample_text_id: entry.textId,
    saved_at: entry.date.includes("T") ? entry.date : `${entry.date}T00:00:00.000Z`,
    new_word_count: entry.newWords,
  }));
}

export function activityRows(userId: string, doneByDate: SyncState["doneByDate"]) {
  return Object.entries(doneByDate).flatMap(([date, day]) => {
    const kindsForLang = (["A", "B", "C"] as const).map((kind) => [kind, day[kind] ?? []] as const);
    const kindLanguages = Array.from(new Set(kindsForLang.flatMap(([, langs]) => langs)));
    const languages = Array.from(new Set([
      ...kindLanguages,
      ...Object.keys(day.minutesByLang ?? {}),
      ...Object.keys(day.reviewsByLang ?? {}),
      ...Object.keys(day.reviewsOkByLang ?? {}),
      ...Object.keys(day.newWordsByLang ?? {}),
    ])).filter((lang): lang is LangCode => ["ja", "es", "fr"].includes(lang));
    return languages.map((language) => {
      const kinds = kindsForLang.filter(([, langs]) => langs.includes(language)).map(([kind]) => kind);
      const hasLangMinutes = day.minutesByLang && Object.hasOwn(day.minutesByLang, language);
      const legacySingleLanguageMinutes = !day.minutesByLang && kindLanguages.length === 1 && kindLanguages[0] === language
        ? day.minutes ?? 0
        : 0;
      return {
        user_id: userId,
        date,
        language,
        kinds,
        minutes: hasLangMinutes ? day.minutesByLang![language] ?? 0 : legacySingleLanguageMinutes,
        sessions: kinds.length,
        new_words: day.newWordsByLang?.[language] ?? 0,
        reviews: day.reviewsByLang?.[language] ?? 0,
        reviews_ok: day.reviewsOkByLang?.[language] ?? 0,
      };
    });
  });
}

async function pushProfile(userId: string, state: SyncState, previous: SyncState, full: boolean) {
  if (!supabase) return;
  const row = profileRow(userId, state);
  const oldRow = profileRow(userId, previous);
  const { upsert } = diffRowsByKey([row], [oldRow], (item) => item.user_id, full);
  if (!upsert.length) return;
  const { error } = await supabase.from("profiles").update(row).eq("user_id", userId);
  if (error) throw error;
}

async function pushLangs(userId: string, state: SyncState, previous: SyncState, full: boolean) {
  if (!supabase) return;
  const currentRows = languageRows(userId, state.langs);
  const previousRows = languageRows(userId, previous.langs);
  const { upsert: rows, removed } = diffRowsByKey(currentRows, previousRows, (row) => `${row.user_id}:${row.language}`, full);
  if (rows.length) {
    const { error } = await supabase.from("user_languages").upsert(rows, { onConflict: "user_id,language" });
    if (error) throw error;
  }
  if (removed.length) {
    const languages = removed.map((key) => key.split(":").at(-1)!);
    const { error } = await supabase.from("user_languages").delete().eq("user_id", userId).in("language", languages);
    if (error) throw error;
  }
}

async function pushWords(userId: string, state: SyncState, previous: SyncState, full: boolean) {
  if (!supabase) return;
  const currentRows = wordRows(userId, state);
  const previousRows = wordRows(userId, previous);
  const { upsert: rows, removed } = diffRowsByKey(currentRows, previousRows, (row) => `${row.language}:${row.word_id}`, full);
  if (rows.length) {
    const { error } = await supabase.from("user_words").upsert(rows, { onConflict: "user_id,language,word_id" });
    if (error) throw error;
  }
  for (const language of ["ja", "es", "fr"] as const) {
    const ids = removed.flatMap((key) => {
      const [rowLanguage, wordId] = key.split(":");
      return rowLanguage === language && wordId ? [wordId] : [];
    });
    if (!ids.length) continue;
    const { error } = await supabase.from("user_words").delete().eq("user_id", userId).eq("language", language).in("word_id", ids);
    if (error) throw error;
  }
}

async function pushCards(userId: string, state: SyncState, previous: SyncState, full: boolean) {
  if (!supabase) return;
  const currentRows = cardRows(userId, state.cards);
  const previousRows = cardRows(userId, previous.cards);
  const { upsert: rows, removed } = diffRowsByKey(currentRows, previousRows, (row) => `${row.language}:${row.word_id}:${row.card_type}`, full);
  if (rows.length) {
    const { error } = await supabase.from("user_cards").upsert(rows, { onConflict: "user_id,language,word_id,card_type" });
    if (error) throw error;
  }
  for (const key of removed) {
    const [language, wordId, type] = key.split(":");
    const { error } = await supabase.from("user_cards").delete().eq("user_id", userId).eq("language", language).eq("word_id", wordId).eq("card_type", type);
    if (error) throw error;
  }
}

async function pushMnemonics(userId: string, state: SyncState, previous: SyncState, full: boolean) {
  if (!supabase) return;
  const currentRows = mnemonicRows(userId, state.userMnemonics);
  const previousRows = mnemonicRows(userId, previous.userMnemonics);
  const { upsert: rows, removed } = diffRowsByKey(currentRows, previousRows, (row) => `${row.language}:${row.word_id}`, full);
  if (rows.length) {
    const { error } = await supabase.from("user_mnemonics").upsert(rows, { onConflict: "user_id,language,word_id" });
    if (error) throw error;
  }
  for (const language of ["ja", "es", "fr"] as const) {
    const ids = removed.flatMap((key) => {
      const [rowLanguage, wordId] = key.split(":");
      return rowLanguage === language && wordId ? [wordId] : [];
    });
    if (!ids.length) continue;
    const { error } = await supabase.from("user_mnemonics").delete().eq("user_id", userId).eq("language", language).in("word_id", ids);
    if (error) throw error;
  }
}

async function pushCustomWords(userId: string, state: SyncState, previous: SyncState, full: boolean) {
  if (!supabase) return;
  const currentRows = customWordRows(userId, state.customWords);
  const previousRows = customWordRows(userId, previous.customWords);
  const { upsert: rows, removed } = diffRowsByKey(currentRows, previousRows, (row) => row.id, full);
  if (rows.length) {
    const { error } = await supabase.from("custom_words").upsert(rows, { onConflict: "id" });
    if (error) throw error;
  }
  const deletable = removed.filter((id) => UUID.test(id));
  if (deletable.length) {
    const { error } = await supabase.from("custom_words").delete().eq("user_id", userId).in("id", deletable);
    if (error) throw error;
  }
}

async function pushLibrary(userId: string, state: SyncState, previous: SyncState, full: boolean) {
  if (!supabase) return;
  const currentRows = textRows(userId, state.library);
  const previousRows = textRows(userId, previous.library);
  const { upsert: rows, removed } = diffRowsByKey(currentRows, previousRows, (row) => row.id, full);
  if (rows.length) {
    const { error } = await supabase.from("texts").upsert(rows, { onConflict: "id" });
    if (error) throw error;
  }
  const deletable = removed.filter((id) => UUID.test(id));
  if (deletable.length) {
    const { error } = await supabase.from("texts").delete().eq("user_id", userId).in("id", deletable);
    if (error) throw error;
  }
}

async function pushActivity(userId: string, state: SyncState, previous: SyncState, full: boolean) {
  if (!supabase) return;
  const currentRows = activityRows(userId, state.doneByDate);
  const previousRows = activityRows(userId, previous.doneByDate);
  const { upsert: rows, removed } = diffRowsByKey(currentRows, previousRows, (row) => `${row.date}:${row.language}`, full);
  if (rows.length) {
    const { error } = await supabase.from("daily_activity").upsert(rows, { onConflict: "user_id,date,language" });
    if (error) throw error;
  }
  for (const key of removed) {
    const [date, language] = key.split(":");
    const { error } = await supabase.from("daily_activity").delete().eq("user_id", userId).eq("date", date).eq("language", language);
    if (error) throw error;
  }
}

export async function pushChangedSlices(userId: string, state: SyncState, previous: SyncState, slices: Set<SyncSlice>, full = false) {
  if (!supabase || !slices.size) return;
  const jobs: Promise<void>[] = [];
  const includeProfile = slices.has("profile");
  if (includeProfile && !full) jobs.push(pushProfile(userId, state, previous, full));
  if (slices.has("langs")) jobs.push(pushLangs(userId, state, previous, full));
  if (slices.has("wordStatus")) jobs.push(pushWords(userId, state, previous, full));
  if (slices.has("cards")) jobs.push(pushCards(userId, state, previous, full));
  if (slices.has("userMnemonics")) jobs.push(pushMnemonics(userId, state, previous, full));
  if (slices.has("customWords")) jobs.push(pushCustomWords(userId, state, previous, full));
  if (slices.has("library")) jobs.push(pushLibrary(userId, state, previous, full));
  if (slices.has("doneByDate")) jobs.push(pushActivity(userId, state, previous, full));
  await Promise.all(jobs);
  if (includeProfile && full) await pushProfile(userId, state, previous, true);
}

export async function initializeUserSync(userId: string, email?: string | null) {
  const hasLoginIntent = consumeLoginIntent(email);
  const current = useApp.getState();
  if (shouldResetLocal(current.ownerId, userId, hasLoginIntent)) current.reset();
  const snapshot = await pullUser(userId);
  if (!snapshot.profile) throw new Error("Supabase profile is missing");
  const local = useApp.getState();
  if (hasLoginIntent && !snapshot.profile.onboarded && local.onboarded) {
    useApp.setState(normalizedLocalIds(local));
    const migrated = useApp.getState();
    await pushChangedSlices(userId, migrated, migrated, new Set(ALL_SLICES), true);
    useApp.setState({ ownerId: userId });
    return;
  }
  useApp.setState(localFromRemote(userId, snapshot, local.doneByDate));
}

export async function syncReviewedCard(userId: string, card: StoredCard, grade: Grade, elapsedMs: number) {
  if (!supabase) return;
  const { data, error } = await supabase
    .from("user_cards")
    .upsert({
      user_id: userId,
      language: card.lang,
      word_id: card.wordId,
      card_type: card.type,
      fsrs_state: card.card,
      due_at: new Date(card.card.due).toISOString(),
      lapses: card.lapses,
    }, { onConflict: "user_id,language,word_id,card_type" })
    .select("id")
    .single();
  if (error) throw error;
  const { error: logError } = await supabase.from("review_logs").insert({
    user_id: userId,
    language: card.lang,
    card_id: data.id,
    card_type: card.type,
    target_id: card.wordId,
    rating: grade,
    elapsed_ms: elapsedMs,
  });
  if (logError) throw logError;
}

export function reportSyncError(error: unknown) {
  console.warn("Supabase sync failed", error);
  if (typeof window !== "undefined") window.dispatchEvent(new Event(SYNC_ERROR_EVENT));
}
