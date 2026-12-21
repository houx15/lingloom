"use client";
import type { Card, Grade } from "./core/fsrs";
import type { LangCode, WordStatus } from "./types";
import {
  useApp,
  type AppState,
  type CustomWord,
  type DoneByDate,
  type LibraryEntry,
  type Outbox,
  type StoredCard,
  type SyncSlice,
} from "./store";
import { supabase } from "./supabase";
import { hasProgress, loadOwnerSnapshot, saveOwnerSnapshot, type SavedOwner } from "./ownerSnapshot";
import { newId } from "./id";

export type { SyncSlice };
export type SyncState = ReturnType<typeof useApp.getState>;
export const SYNC_ERROR_EVENT = "lingloom:sync-error";
export const SLICES: SyncSlice[] = ["profile", "langs", "wordStatus", "cards", "userMnemonics", "customWords", "library", "doneByDate"];
const PROFILE_KEYS: (keyof AppState)[] = [
  "displayName", "uiLang", "onboarded", "activeLang", "pinnedLang", "anchor", "sessionsPerDay", "silent",
  "autoAdjust", "reminder", "reminderTime", "furigana", "showStress", "showSilent", "showGender", "fontScale",
  "recentTopics", "tipsSeen",
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type ProfileRow = {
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

export type RemoteSnapshot = {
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

export function profileRow(userId: string, state: SyncState) {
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

export function languageRows(userId: string, langs: SyncState["langs"]) {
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

export function cardRows(userId: string, cards: StoredCard[]) {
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

export function mnemonicRows(userId: string, mnemonics: SyncState["userMnemonics"]) {
  return Object.entries(mnemonics).flatMap(([key, text]) => {
    const [language, ...rest] = key.split(":");
    const wordId = rest.join(":");
    if (!wordId || !["ja", "es", "fr"].includes(language)) return [];
    return [{ user_id: userId, language: language as LangCode, word_id: wordId, text, source: "self" }];
  });
}

export function customWordRows(userId: string, words: CustomWord[]) {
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

export function textRows(userId: string, entries: LibraryEntry[]) {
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


// ---------------------------------------------------------------------------
// Outbox: local changes the cloud has not confirmed yet.
// The local store is the source of truth; a slice is only considered synced once its write succeeded.
// ---------------------------------------------------------------------------

export type KeyedRow = { key: string; row: Record<string, unknown> };
export type PushPlan = Partial<Record<SyncSlice, { upsert: KeyedRow[]; remove: string[] }>>;

/** The rows a slice would write to the cloud, each with the key that identifies it in its table. */
export function rowsForSlice(userId: string, slice: SyncSlice, state: SyncState): KeyedRow[] {
  switch (slice) {
    case "profile":
      return [{ key: "profile", row: profileRow(userId, state) }];
    case "langs":
      return languageRows(userId, state.langs).map((row) => ({ key: row.language, row }));
    case "wordStatus":
      return wordRows(userId, state).map((row) => ({ key: `${row.language}:${row.word_id}`, row }));
    case "cards":
      return cardRows(userId, state.cards).map((row) => ({ key: `${row.language}:${row.word_id}:${row.card_type}`, row }));
    case "userMnemonics":
      return mnemonicRows(userId, state.userMnemonics).map((row) => ({ key: `${row.language}:${row.word_id}`, row }));
    case "customWords":
      return customWordRows(userId, state.customWords).map((row) => ({ key: row.id, row }));
    case "library":
      return textRows(userId, state.library).map((row) => ({ key: row.id, row }));
    case "doneByDate":
      return activityRows(userId, state.doneByDate).map((row) => ({ key: `${row.date}:${row.language}`, row }));
  }
}

function remoteRowKey(slice: SyncSlice, row: Record<string, unknown>): string {
  switch (slice) {
    case "profile":
      return "profile";
    case "langs":
      return String(row.language);
    case "wordStatus":
    case "userMnemonics":
      return `${row.language}:${row.word_id}`;
    case "cards":
      return `${row.language}:${row.word_id}:${row.card_type}`;
    case "customWords":
    case "library":
      return String(row.id);
    case "doneByDate":
      return `${row.date}:${row.language}`;
  }
}

const jsonRows = (userId: string, slice: SyncSlice, state: SyncState) =>
  new Map(rowsForSlice(userId, slice, state).map((item) => [item.key, JSON.stringify(item.row)]));

export function dirtySlices(outbox: Outbox): SyncSlice[] {
  return SLICES.filter((slice) => outbox[slice] && (outbox[slice]!.upsert.length > 0 || outbox[slice]!.remove.length > 0));
}

export function outboxCount(outbox: Outbox): number {
  return dirtySlices(outbox).reduce((sum, slice) => sum + outbox[slice]!.upsert.length + outbox[slice]!.remove.length, 0);
}

/** Folds what changed between two states into the outbox; entries stay until a write confirms them. */
export function recordChanges(outbox: Outbox, previous: SyncState, current: SyncState, slices: Iterable<SyncSlice>): Outbox {
  const next: Outbox = {};
  for (const slice of Object.keys(outbox) as SyncSlice[]) {
    next[slice] = { upsert: [...outbox[slice]!.upsert], remove: [...outbox[slice]!.remove] };
  }
  for (const slice of slices) {
    const before = jsonRows("local", slice, previous);
    const after = jsonRows("local", slice, current);
    const entry = next[slice] ?? (next[slice] = { upsert: [], remove: [] });
    for (const [key, row] of after) {
      if (before.get(key) !== row && !entry.upsert.includes(key)) entry.upsert.push(key);
    }
    for (const key of before.keys()) {
      if (!after.has(key) && !entry.remove.includes(key)) entry.remove.push(key);
    }
    entry.upsert = entry.upsert.filter((key) => after.has(key));
    entry.remove = entry.remove.filter((key) => !after.has(key));
    if (!entry.upsert.length && !entry.remove.length) delete next[slice];
  }
  return next;
}

/** What to write right now: the current rows for every unconfirmed key, plus the pending deletions. */
export function planPush(userId: string, state: SyncState, outbox: Outbox): PushPlan {
  const plan: PushPlan = {};
  for (const slice of dirtySlices(outbox)) {
    const entry = outbox[slice]!;
    plan[slice] = {
      upsert: rowsForSlice(userId, slice, state).filter((item) => entry.upsert.includes(item.key)),
      remove: [...entry.remove],
    };
  }
  return plan;
}

const checkError = (error: { message: string } | null) => {
  if (error) throw error;
};

async function deleteByIds(table: string, userId: string, column: string, ids: string[], extra?: { column: string; value: string }) {
  if (!ids.length) return;
  let query = supabase!.from(table).delete().eq("user_id", userId);
  if (extra) query = query.eq(extra.column, extra.value);
  const { error } = await query.in(column, ids);
  checkError(error);
}

/** Keys look like `language:word_id` or `language:word_id:card_type`; ids may themselves contain colons. */
async function deleteByWord(table: string, userId: string, keys: string[], typeColumn?: "card_type") {
  for (const language of ["ja", "es", "fr"] as const) {
    const prefix = `${language}:`;
    const own = keys.filter((key) => key.startsWith(prefix));
    if (!own.length) continue;
    if (!typeColumn) {
      await deleteByIds(table, userId, "word_id", own.map((key) => key.slice(prefix.length)), { column: "language", value: language });
      continue;
    }
    for (const key of own) {
      const rest = key.slice(prefix.length);
      const cut = rest.lastIndexOf(":");
      const { error } = await supabase!.from(table).delete()
        .eq("user_id", userId).eq("language", language).eq("word_id", rest.slice(0, cut)).eq(typeColumn, rest.slice(cut + 1));
      checkError(error);
    }
  }
}

async function pushSlice(userId: string, slice: SyncSlice, part: NonNullable<PushPlan[SyncSlice]>) {
  if (!supabase) return;
  const rows = part.upsert.map((item) => item.row);
  switch (slice) {
    case "profile": {
      if (!rows.length) return;
      const { error } = await supabase.from("profiles").update(rows[0]).eq("user_id", userId);
      checkError(error);
      return;
    }
    case "langs": {
      if (rows.length) {
        const { error } = await supabase.from("user_languages").upsert(rows, { onConflict: "user_id,language" });
        checkError(error);
      }
      await deleteByIds("user_languages", userId, "language", part.remove);
      return;
    }
    case "wordStatus": {
      if (rows.length) {
        const { error } = await supabase.from("user_words").upsert(rows, { onConflict: "user_id,language,word_id" });
        checkError(error);
      }
      await deleteByWord("user_words", userId, part.remove);
      return;
    }
    case "cards": {
      if (rows.length) {
        const { error } = await supabase.from("user_cards").upsert(rows, { onConflict: "user_id,language,word_id,card_type" });
        checkError(error);
      }
      await deleteByWord("user_cards", userId, part.remove, "card_type");
      return;
    }
    case "userMnemonics": {
      if (rows.length) {
        const { error } = await supabase.from("user_mnemonics").upsert(rows, { onConflict: "user_id,language,word_id" });
        checkError(error);
      }
      await deleteByWord("user_mnemonics", userId, part.remove);
      return;
    }
    case "customWords": {
      if (rows.length) {
        const { error } = await supabase.from("custom_words").upsert(rows, { onConflict: "id" });
        checkError(error);
      }
      await deleteByIds("custom_words", userId, "id", part.remove.filter((id) => UUID.test(id)));
      return;
    }
    case "library": {
      if (rows.length) {
        const { error } = await supabase.from("texts").upsert(rows, { onConflict: "id" });
        checkError(error);
      }
      await deleteByIds("texts", userId, "id", part.remove.filter((id) => UUID.test(id)));
      return;
    }
    case "doneByDate": {
      if (rows.length) {
        const { error } = await supabase.from("daily_activity").upsert(rows, { onConflict: "user_id,date,language" });
        checkError(error);
      }
      for (const key of part.remove) {
        const cut = key.lastIndexOf(":");
        const { error } = await supabase.from("daily_activity").delete().eq("user_id", userId).eq("date", key.slice(0, cut)).eq("language", key.slice(cut + 1));
        checkError(error);
      }
    }
  }
}

export type PushOutcome = { pushed: PushPlan; failed: SyncSlice[] };

/** Writes every planned slice independently; a failing slice does not hold the others back. */
export async function pushOutbox(userId: string, plan: PushPlan): Promise<PushOutcome> {
  const pushed: PushPlan = {};
  const failed: SyncSlice[] = [];
  await Promise.all((Object.entries(plan) as [SyncSlice, NonNullable<PushPlan[SyncSlice]>][]).map(async ([slice, part]) => {
    try {
      await pushSlice(userId, slice, part);
      pushed[slice] = part;
    } catch {
      failed.push(slice);
    }
  }));
  return { pushed, failed };
}

/** Clears the entries a successful push confirmed. A key changed again while the write was in flight stays. */
export function acknowledge(outbox: Outbox, pushed: PushPlan, userId: string, state: SyncState): Outbox {
  const next: Outbox = {};
  for (const slice of Object.keys(outbox) as SyncSlice[]) {
    next[slice] = { upsert: [...outbox[slice]!.upsert], remove: [...outbox[slice]!.remove] };
  }
  for (const [slice, part] of Object.entries(pushed) as [SyncSlice, NonNullable<PushPlan[SyncSlice]>][]) {
    const entry = next[slice];
    if (!entry) continue;
    const sent = new Map(part.upsert.map((item) => [item.key, JSON.stringify(item.row)]));
    const current = jsonRows(userId, slice, state);
    const sentRemove = new Set(part.remove);
    entry.upsert = entry.upsert.filter((key) => {
      if (!sent.has(key)) return true;
      if (!current.has(key)) return false;
      return current.get(key) !== sent.get(key);
    });
    entry.remove = entry.remove.filter((key) => !sentRemove.has(key));
    if (!entry.upsert.length && !entry.remove.length) delete next[slice];
  }
  return next;
}

// ---------------------------------------------------------------------------
// Reconciliation: the cloud copy is merged into the local one, never pasted over it.
// ---------------------------------------------------------------------------

const laterCard = (remote: Record<string, unknown>, mine: Record<string, unknown>): Record<string, unknown> => {
  // A card on this device may still hold Date objects; one that came from storage or the cloud holds strings.
  const reviewedAt = (row: Record<string, unknown>) => {
    const value = (row.fsrs_state as { last_review?: string | Date } | undefined)?.last_review;
    if (!value) return 0;
    return value instanceof Date ? value.getTime() : Date.parse(String(value));
  };
  const reps = (row: Record<string, unknown>) => Number((row.fsrs_state as { reps?: number } | undefined)?.reps ?? 0);
  const [remoteAt, mineAt] = [reviewedAt(remote), reviewedAt(mine)];
  if (mineAt !== remoteAt) return mineAt > remoteAt ? mine : remote;
  return reps(remote) > reps(mine) ? remote : mine;
};

const maxActivity = (remote: Record<string, unknown>, mine: Record<string, unknown>): Record<string, unknown> => {
  const merged: Record<string, unknown> = { ...remote };
  for (const column of ["minutes", "sessions", "new_words", "reviews", "reviews_ok"]) {
    merged[column] = Math.max(Number(remote[column] ?? 0), Number(mine[column] ?? 0));
  }
  const kinds = (row: Record<string, unknown>) => (Array.isArray(row.kinds) ? (row.kinds as string[]) : []);
  merged.kinds = Array.from(new Set([...kinds(remote), ...kinds(mine)]));
  return merged;
};

const TABLES: Record<Exclude<SyncSlice, "profile">, keyof RemoteSnapshot> = {
  langs: "langs", wordStatus: "words", cards: "cards", userMnemonics: "mnemonics", customWords: "customWords", library: "texts", doneByDate: "activity",
};

/**
 * Merges the cloud snapshot with local rows.
 * - `everything`: no local row was ever confirmed (guest data), so every local row is kept.
 * - otherwise: only rows with unconfirmed changes (the outbox) are kept over the cloud copy, so a
 *   device holding older data never pushes that data over newer work done elsewhere.
 * Returns the merged snapshot and what still has to be written.
 */
export function mergeSnapshot(userId: string, input: { snapshot: RemoteSnapshot; local: SyncState; outbox: Outbox; everything: boolean }): { snapshot: RemoteSnapshot; outbox: Outbox } {
  const { snapshot, local, outbox, everything } = input;
  const merged: RemoteSnapshot = {
    profile: snapshot.profile,
    langs: [...snapshot.langs], words: [...snapshot.words], cards: [...snapshot.cards], mnemonics: [...snapshot.mnemonics],
    customWords: [...snapshot.customWords], texts: [...snapshot.texts], activity: [...snapshot.activity],
  };
  const keepProfile = everything ? local.onboarded : Boolean(outbox.profile?.upsert.includes("profile"));
  if (keepProfile && snapshot.profile) {
    merged.profile = { ...profileRow(userId, local), onboarded: snapshot.profile.onboarded || local.onboarded };
  }
  const overlay = (slice: SyncSlice, remoteRows: Record<string, unknown>[], combine?: (remote: Record<string, unknown>, mine: Record<string, unknown>) => Record<string, unknown>) => {
    const mine = new Map(rowsForSlice(userId, slice, local).map((item) => [item.key, item.row]));
    const entry = outbox[slice];
    const wanted = new Set(entry?.upsert ?? []);
    const deleted = new Set(entry?.remove ?? []);
    const result: Record<string, unknown>[] = [];
    const seen = new Set<string>();
    for (const row of remoteRows) {
      const key = remoteRowKey(slice, row);
      if (deleted.has(key)) continue;
      seen.add(key);
      const own = mine.get(key);
      result.push(own && (everything || wanted.has(key)) ? (combine ? combine(row, own) : own) : row);
    }
    for (const [key, row] of mine) {
      if (!seen.has(key) && (everything || wanted.has(key))) result.push(row);
    }
    return result;
  };
  merged.langs = overlay("langs", snapshot.langs);
  merged.words = overlay("wordStatus", snapshot.words);
  merged.cards = overlay("cards", snapshot.cards, everything ? laterCard : undefined);
  merged.mnemonics = overlay("userMnemonics", snapshot.mnemonics);
  merged.customWords = overlay("customWords", snapshot.customWords);
  merged.texts = overlay("library", snapshot.texts);
  merged.activity = overlay("doneByDate", snapshot.activity, maxActivity);

  return { snapshot: merged, outbox: pendingChanges(snapshot, merged) };
}

const SNAPSHOT_KEYS = ["displayName", "uiLang", "onboarded", "activeLang", "pinnedLang", "anchor", "sessionsPerDay", "silent", "autoAdjust", "reminder", "reminderTime", "furigana", "showStress", "showSilent", "showGender", "fontScale", "recentTopics", "tipsSeen", "langs", "wordStatus", "library", "doneByDate", "cards", "userMnemonics", "customWords", "generatedTexts", "wordMemoryActive"] as const satisfies readonly (keyof AppState)[];

/** The slice of a saved owner snapshot laid over the current (empty or guest) state. */
function withSavedState(base: SyncState, saved: SavedOwner): SyncState {
  const picked = Object.fromEntries(SNAPSHOT_KEYS.filter((key) => key in saved.state).map((key) => [key, saved.state[key]]));
  return { ...base, ...picked } as SyncState;
}

/** Everything in `merged` that differs from the cloud copy: what still has to be written. */
export function pendingChanges(remote: RemoteSnapshot, merged: RemoteSnapshot): Outbox {
  const pending: Outbox = {};
  if (changed(remote.profile, merged.profile)) pending.profile = { upsert: ["profile"], remove: [] };
  for (const slice of Object.keys(TABLES) as Exclude<SyncSlice, "profile">[]) {
    const { upsert, removed } = diffRowsByKey(
      merged[TABLES[slice]] as Record<string, unknown>[],
      remote[TABLES[slice]] as Record<string, unknown>[],
      (row) => remoteRowKey(slice, row),
    );
    if (upsert.length || removed.length) pending[slice] = { upsert: upsert.map((row) => remoteRowKey(slice, row)), remove: removed };
  }
  return pending;
}

/**
 * Called whenever a session becomes active (launch, sign-in). Pulls the cloud copy and reconciles it with
 * what is on this device, so nothing confirmed is lost and nothing unconfirmed is dropped:
 * - same account: unconfirmed local changes are kept and written; everything else takes the cloud copy;
 * - guest data: merged into the account as a whole (a copy is kept under "guest" first);
 * - another account's data: set aside under that account, then this account's own saved data resumes.
 * In every case what this device last kept for the account (a sign-out with unsynced work) comes back.
 * Returns how many changes still need a write.
 */
export async function initializeUserSync(userId: string): Promise<number> {
  if (!supabase) throw new Error("Supabase is not configured");
  const snapshot = await pullUser(userId);
  if (!snapshot.profile) throw new Error("Supabase profile is missing");
  const current = useApp.getState();
  const saved = current.ownerId === userId ? null : loadOwnerSnapshot(userId);
  const restored: Partial<AppState> = {};
  let local = current;
  let outbox: Outbox = {};
  let everything = false;
  if (current.ownerId === userId) {
    outbox = current.outbox;
  } else {
    if (current.ownerId === null) {
      if (hasProgress(current, current.outbox)) saveOwnerSnapshot("guest", current);
      useApp.setState(normalizedLocalIds(useApp.getState()));
      everything = true;
    } else {
      saveOwnerSnapshot(current.ownerId, current);
      useApp.getState().reset();
    }
    local = useApp.getState();
  }
  const merged = mergeSnapshot(userId, { snapshot, local, outbox, everything });
  if (saved) {
    local = withSavedState(useApp.getState(), saved);
    const back = mergeSnapshot(userId, { snapshot: merged.snapshot, local, outbox: saved.outbox, everything: false });
    merged.snapshot = back.snapshot;
    if ("generatedTexts" in saved.state) restored.generatedTexts = saved.state.generatedTexts as AppState["generatedTexts"];
    if ("wordMemoryActive" in saved.state) restored.wordMemoryActive = Boolean(saved.state.wordMemoryActive);
  }
  const pending = pendingChanges(snapshot, merged.snapshot);
  useApp.setState({ ...localFromRemote(userId, merged.snapshot, local.doneByDate), ...restored, outbox: pending });
  return outboxCount(pending);
}

/** Writes one reviewed card right away (the outbox still covers it if this fails). */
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
