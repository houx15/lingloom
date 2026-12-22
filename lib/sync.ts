"use client";
import { createEmptyCard, timestamp, type Card } from "./core/fsrs";
import type { LangCode, WordStatus } from "./types";
import {
  GUEST_OWNER,
  nextRev,
  useApp,
  type AppState,
  type CustomWord,
  type DoneByDate,
  type LibraryEntry,
  type JournalEntry,
  type Outbox,
  type OutboxEntry,
  type OutboxKey,
  type OutboxMap,
  type StoredCard,
  type SyncSlice,
} from "./store";
import { supabase } from "./supabase";
import { consumeOwnerSnapshot, loadOwnerSnapshot, saveOwnerSnapshot, type SavedOwner } from "./ownerSnapshot";
import { newId } from "./id";
import { isProgress, localIsNewerCard, mergeProgress, pushProgress, readProgress, readRows, sameFields, type Confirmation } from "./progress";
export { localIsNewerCard } from "./progress";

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
  user_id?: string;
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

/** A stored or cloud card back to life. A row that is not a complete FSRS card starts over as a new one. */
function reviveCard(value: unknown): Card {
  const card = (value ?? {}) as Record<string, unknown>;
  const complete = typeof card.stability === "number" && typeof card.difficulty === "number" && typeof card.state === "number" && card.due;
  if (!complete) return createEmptyCard(new Date());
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

const languageFromRow = (row: Record<string, unknown>) => ({
  code: row.language as LangCode,
  mode: row.mode as "main" | "light",
  dailyLimit: Number(row.daily_new_limit),
  theme: Number(row.theme_no),
  accent: (row.accent_pref ?? undefined) as "latam" | "spain" | undefined,
});

function localFromRemote(
  userId: string,
  snapshot: RemoteSnapshot,
  localDoneByDate: Record<string, DoneByDate>,
) {
  const profile = snapshot.profile;
  if (!profile) throw new Error("Supabase profile is missing");
  const langs = snapshot.langs.map(languageFromRow);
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
  const cards: StoredCard[] = snapshot.cards.map(remoteCardToLocal);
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
      ...(row.created_at ? { rev: Date.parse(String(row.created_at)) || undefined, dev: undefined } : {}),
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
  const [profile, langs, words, cards, mnemonics, customWords, texts, activity] = await Promise.all([
    supabase.from("profiles").select("*").eq("user_id", userId).maybeSingle(),
    readProgress(userId, "langs"), readProgress(userId, "wordStatus"), readProgress(userId, "cards"),
    readRows(userId, "user_mnemonics", ["language", "word_id"]), readRows(userId, "custom_words", ["id"]),
    readRows(userId, "texts", ["id"], true), readProgress(userId, "doneByDate"),
  ]);
  if (profile.error) throw profile.error;
  return { profile: profile.data as ProfileRow | null, langs, words, cards, mnemonics, customWords, texts, activity };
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

/** Pre-version cards use the last rating time as the initial logical revision. */
export function cardVersion(stored: StoredCard) {
  return { rev: stored.rev ?? timestamp(stored.card.last_review), dev: stored.dev ?? "" };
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
    payload: cardVersion(stored),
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
    // When the reading was finished, on the device's own clock: the record's version.
    created_at: new Date(entry.rev ?? Date.parse(`${entry.date}T00:00:00.000Z`)).toISOString(),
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
// Journal, one merge rule, reconciliation and writes.
//
// The rule (written up in implementation-notes.md, "The merge rule"):
// - the local store is the source of truth; every change to a synced record is written to that owner's
//   journal at once, whatever phase the sync is in, and leaves it only after the cloud confirmed the write;
// - a cloud copy is never pasted over the store: the two are merged record by record, at startup, on
//   sign-in, for guest data and after sign-out alike;
// - cards keep the newer record (rated, reps, revision, time, device) whichever side it is on;
//   readings are unioned; for every other record the journal decides: a record changed here and not yet
//   confirmed stays, everything else takes the cloud copy;
// - the journal belongs to an owner (account id or "guest") and a sign-out never touches it.
// ---------------------------------------------------------------------------

export type KeyedRow = { key: string; row: Record<string, unknown>; rev?: number };
export type PlannedRow = JournalEntry & { row: Record<string, unknown> };
export type PushPart = { upsert: PlannedRow[]; remove: JournalEntry[] };
export type PushPlan = Partial<Record<SyncSlice, PushPart>>;

export const ownerKey = (ownerId: string | null): string => ownerId ?? GUEST_OWNER;
export const journalFor = (outbox: OutboxMap, ownerId: string | null): Outbox => outbox[ownerKey(ownerId)] ?? {};
const isJournaled = (journal: Outbox | null, slice: OutboxKey, key: string) =>
  journal === null || Boolean(journal[slice]?.upsert.some((entry) => entry.key === key));
const journalRev = (journal: Outbox | null, slice: OutboxKey, key: string): number | undefined =>
  journal?.[slice]?.upsert.find((entry) => entry.key === key)?.rev;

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
      return cardRows(userId, state.cards).map((row) => ({ key: `${row.language}:${row.word_id}:${row.card_type}`, row, rev: (row.payload as { rev: number }).rev }));
    case "userMnemonics":
      return mnemonicRows(userId, state.userMnemonics).map((row) => ({ key: `${row.language}:${row.word_id}`, row }));
    case "customWords":
      return customWordRows(userId, state.customWords).map((row) => ({ key: row.id, row }));
    case "library":
      return textRows(userId, state.library).map((row) => ({ key: row.id, row, rev: Date.parse(row.created_at) || undefined }));
    case "doneByDate":
      return activityRows(userId, state.doneByDate).map((row) => ({ key: `${row.date}:${row.language}`, row }));
  }
}

export function remoteRowKey(slice: SyncSlice, row: Record<string, unknown>): string {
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

const cloneJournal = (journal: Outbox): Outbox => Object.fromEntries(
  (Object.entries(journal) as [OutboxKey, OutboxEntry][]).map(([slice, entry]) => [
    slice,
    { upsert: entry.upsert.map((e) => ({ ...e })), remove: entry.remove.map((e) => ({ ...e })) },
  ]),
);

// ---- journal bookkeeping ---------------------------------------------------

export function dirtyKeys(journal: Outbox): OutboxKey[] {
  return (Object.keys(journal) as OutboxKey[]).filter((slice) => {
    const entry = journal[slice]!;
    return entry.upsert.length > 0 || entry.remove.length > 0;
  });
}

export function outboxCount(journal: Outbox | undefined): number {
  return (Object.values(journal ?? {}) as OutboxEntry[]).reduce((sum, entry) => sum + entry.upsert.length + entry.remove.length, 0);
}

/**
 * Folds what changed between two states into the journal. Every changed or added row key is stamped
 * with a new revision (never lower than its previous one); a removed key is recorded as a removal.
 * Entries stay until a write confirms them.
 */
export function recordJournal(journal: Outbox, previous: SyncState, current: SyncState, slices: Iterable<SyncSlice>, now = Date.now()): Outbox {
  const next = cloneJournal(journal);
  for (const slice of slices) {
    const before = jsonRows("local", slice, previous);
    const after = jsonRows("local", slice, current);
    const entry = next[slice] ?? (next[slice] = { upsert: [], remove: [] });
    const replace = (key: string, kind: "upsert" | "remove") => {
      const prior = entry.upsert.find((e) => e.key === key) ?? entry.remove.find((e) => e.key === key);
      const rev = nextRev(prior?.rev, now);
      let base: Record<string, unknown> | undefined;
      if (slice === "wordStatus" || slice === "langs" || slice === "profile") {
        const old = JSON.parse(before.get(key) ?? "{}");
        base = { ...(prior?.base ?? old) };
        // Preserve the intent to undo a preference while its first PATCH is
        // in flight. A touched field stays dirty even if it returns to its base.
        if (slice !== "wordStatus") {
          const edited = JSON.parse(after.get(key) ?? "{}");
          for (const field of Object.keys(edited)) if (changed(old[field], edited[field])) delete base![field];
        }
      }
      entry.upsert = entry.upsert.filter((e) => e.key !== key);
      entry.remove = entry.remove.filter((e) => e.key !== key);
      entry[kind].push({ key, rev, ...(base ? { base } : {}) });
    };
    for (const [key, row] of after) if (before.get(key) !== row) replace(key, "upsert");
    for (const key of before.keys()) if (!after.has(key)) replace(key, "remove");
    entry.upsert = entry.upsert.filter((e) => after.has(e.key));
    entry.remove = entry.remove.filter((e) => !after.has(e.key));
    if (!entry.upsert.length && !entry.remove.length) delete next[slice];
  }
  return next;
}

/** Queues one review log row for the owner's next flush (the card itself travels through the cards slice). */
export function journalReviewLog(outbox: OutboxMap, ownerId: string, row: Record<string, unknown>, now = Date.now()): OutboxMap {
  const journal = cloneJournal(journalFor(outbox, ownerId));
  const entry = journal.reviewLogs ?? (journal.reviewLogs = { upsert: [], remove: [] });
  entry.upsert.push({ key: newId(), rev: nextRev(entry.upsert.at(-1)?.rev, now), row });
  return { ...outbox, [ownerKey(ownerId)]: journal };
}

// ---- writes ----------------------------------------------------------------

/** What to write right now: the current rows for every unconfirmed key, plus the pending deletions. */
export function planPush(userId: string, state: SyncState, journal: Outbox): PushPlan {
  const plan: PushPlan = {};
  for (const slice of dirtyKeys(journal)) {
    if (slice === "reviewLogs") continue;
    const entry = journal[slice]!;
    const current = new Map(rowsForSlice(userId, slice, state).map((item) => [item.key, item.row]));
    const upsert = entry.upsert.flatMap((e): PlannedRow[] => {
      const row = current.get(e.key);
      return row ? [{ ...e, row }] : [];
    });
    if (upsert.length || entry.remove.length) plan[slice] = { upsert, remove: entry.remove.map((e) => ({ ...e })) };
  }
  return plan;
}

export const plannedLogs = (journal: Outbox): PlannedRow[] =>
  (journal.reviewLogs?.upsert ?? []).filter((entry): entry is PlannedRow => Boolean(entry.row));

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
async function deleteByWord(table: string, userId: string, keys: string[]) {
  for (const language of ["ja", "es", "fr"] as const) {
    const prefix = `${language}:`;
    const own = keys.filter((key) => key.startsWith(prefix));
    if (!own.length) continue;
    await deleteByIds(table, userId, "word_id", own.map((key) => key.slice(prefix.length)), { column: "language", value: language });
  }
}

async function pushSlice(userId: string, slice: SyncSlice, part: NonNullable<PushPlan[SyncSlice]>) {
  if (!supabase) return;
  const rows = part.upsert.map((item) => item.row);
  switch (slice) {
    case "profile": {
      if (!rows.length) return;
      const base = part.upsert[0].base;
      const patch = Object.fromEntries(Object.entries(rows[0]).filter(([key, value]) =>
        key !== "user_id" && (!base || changed(base[key], value))));
      if (!Object.keys(patch).length) return;
      const { data, error } = await supabase.from("profiles").update(patch).eq("user_id", userId).select("user_id");
      checkError(error);
      if (data?.length !== 1) throw new Error("Profile update was not confirmed");
      return;
    }
    case "userMnemonics": {
      if (rows.length) {
        const { error } = await supabase.from("user_mnemonics").upsert(rows, { onConflict: "user_id,language,word_id" });
        checkError(error);
      }
      await deleteByWord("user_mnemonics", userId, part.remove.map((e) => e.key));
      return;
    }
    case "customWords": {
      if (rows.length) {
        const { error } = await supabase.from("custom_words").upsert(rows, { onConflict: "id" });
        checkError(error);
      }
      await deleteByIds("custom_words", userId, "id", part.remove.map((e) => e.key).filter((id) => UUID.test(id)));
      return;
    }
    case "library": {
      if (rows.length) {
        const { error } = await supabase.from("texts").upsert(rows, { onConflict: "id" });
        checkError(error);
      }
      await deleteByIds("texts", userId, "id", part.remove.map((e) => e.key).filter((id) => UUID.test(id)));
      return;
    }
  }
}

export type PushOutcome = { confirmed?: Confirmation[]; pushed: PushPlan; logsPushed: PlannedRow[] | null; failed: OutboxKey[] };

/** Writes every planned slice and the queued review logs independently; a failure does not hold the others back. */
export async function pushOutbox(userId: string, plan: PushPlan, logs: PlannedRow[], active: () => boolean): Promise<PushOutcome> {
  const confirmed: Confirmation[] = [];
  const pushed: PushPlan = {};
  const failed: OutboxKey[] = [];
  const jobs: Promise<void>[] = [];
  if (logs.length) {
    jobs.push((async () => {
      try {
        if (!supabase) return;
        const { error } = await supabase.from("review_logs").upsert(
          logs.map(({ key, row }) => ({ ...row, client_event_id: key })),
          { onConflict: "user_id,client_event_id", ignoreDuplicates: true },
        );
        // An old schema explicitly rejected the request before inserting rows.
        // Never switch to an unkeyed insert on an ambiguous network failure.
        if (error?.code === "PGRST204" && error.message.includes("client_event_id")) {
          checkError((await supabase.from("review_logs").insert(logs.map((entry) => entry.row))).error);
        } else checkError(error);
      } catch {
        failed.push("reviewLogs");
      }
    })());
  }
  for (const [slice, part] of Object.entries(plan) as [SyncSlice, NonNullable<PushPlan[SyncSlice]>][]) {
    jobs.push((async () => {
      try {
        if (isProgress(slice)) {
          const results = await pushProgress(userId, slice, part, (item, kind) => active() &&
            Boolean(useApp.getState().outbox[userId]?.[slice]?.[kind].some((e) => e.key === item.key && e.rev === item.rev)));
          const accepted: PushPart = { upsert: [], remove: [] };
          for (const result of results) {
            if (result.kind === "upsert") accepted.upsert.push(result.item as PlannedRow);
            else accepted.remove.push(result.item);
          }
          pushed[slice] = accepted;
          confirmed.push(...results);
        } else {
          await pushSlice(userId, slice, part);
          pushed[slice] = part;
        }
      } catch {
        failed.push(slice);
      }
    })());
  }
  await Promise.all(jobs);
  return { confirmed, pushed, logsPushed: logs.length && !failed.includes("reviewLogs") ? logs : null, failed };
}

/**
 * Clears the entries a successful push confirmed. An entry changed again while the write was in flight
 * carries a higher revision and stays.
 */
export function acknowledge(journal: Outbox, outcome: PushOutcome): Outbox {
  const next = cloneJournal(journal);
  for (const [slice, part] of Object.entries(outcome.pushed) as [SyncSlice, NonNullable<PushPlan[SyncSlice]>][]) {
    const entry = next[slice];
    if (!entry) continue;
    const sent = new Map(part.upsert.map((item) => [item.key, item.rev]));
    const sentRemove = new Map(part.remove.map((item) => [item.key, item.rev]));
    entry.upsert = entry.upsert.filter((e) => !(sent.has(e.key) && e.rev === sent.get(e.key)));
    entry.remove = entry.remove.filter((e) => !(sentRemove.has(e.key) && e.rev === sentRemove.get(e.key)));
    if (!entry.upsert.length && !entry.remove.length) delete next[slice];
  }
  if (outcome.logsPushed?.length && next.reviewLogs) {
    const sent = new Set(outcome.logsPushed.map((entry) => entry.key));
    next.reviewLogs = { ...next.reviewLogs, upsert: next.reviewLogs.upsert.filter((e) => !sent.has(e.key)) };
    if (!next.reviewLogs.upsert.length) delete next.reviewLogs;
  }
  return next;
}

// ---- the merge rule --------------------------------------------------------

type Payload = { rev?: number; dev?: string };

export function remoteCardToLocal(row: Record<string, unknown>): StoredCard {
  const lang = row.language as LangCode;
  const type = row.card_type as StoredCard["type"];
  const wordId = String(row.word_id);
  const payload = (row.payload ?? {}) as Payload;
  const rev = Number(payload.rev ?? 0);
  return {
    id: storedCardKey(lang, type, wordId),
    lang,
    wordId,
    type,
    lapses: Number(row.lapses ?? 0),
    card: reviveCard(row.fsrs_state),
    ...(Number.isFinite(rev) && rev > 0 ? { rev } : {}),
    ...(payload.dev ? { dev: payload.dev } : {}),
  };
}

const unionStrings = (a: unknown, b: unknown, cap = 20): string[] => {
  const list = [...(Array.isArray(a) ? (a as string[]) : []), ...(Array.isArray(b) ? (b as string[]) : [])];
  return Array.from(new Set(list)).slice(0, cap);
};

type MergeOptions = {
  /** Whether a local row that the cloud does not have is kept (a record the device holds is never dropped). */
  keepLocalOnly: (local: KeyedRow) => boolean;
  /** When both sides have the key: does the local row replace the cloud's? */
  keep: (local: KeyedRow, remote: Record<string, unknown>) => boolean;
  combine?: (remote: Record<string, unknown>, local: Record<string, unknown>) => Record<string, unknown>;
};

/** Merges one slice record by record; a collection is never replaced as a whole. */
function mergeRows(slice: SyncSlice, local: KeyedRow[], remote: Record<string, unknown>[], journal: Outbox | null, options: MergeOptions): Record<string, unknown>[] {
  const localByKey = new Map(local.map((item) => [item.key, item]));
  const removals = journal?.[slice]?.remove ?? [];
  const removed = new Set(removals.filter((item) => {
    if (!isProgress(slice)) return true;
    if (slice !== "wordStatus") return false;
    const row = remote.find((r) => remoteRowKey(slice, r) === item.key);
    return !row || row.status === item.base?.status;
  }).map((item) => item.key));
  const out: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const remoteRow of remote) {
    const key = remoteRowKey(slice, remoteRow);
    if (removed.has(key)) continue;
    seen.add(key);
    const mine = localByKey.get(key);
    if (mine && options.keep(mine, remoteRow)) {
      out.push(options.combine ? options.combine(remoteRow, mine.row) : mine.row);
    } else out.push(remoteRow);
  }
  for (const [key, mine] of localByKey) {
    if (!seen.has(key) && !removed.has(key) && options.keepLocalOnly(mine)) out.push(mine.row);
  }
  return out;
}

/**
 * The one merge rule, applied to a cloud snapshot and a local state.
 * - `journal === null`: nothing local was ever confirmed (guest data), so every local record is pending.
 *   An established account keeps its preferences, and new languages and progress merge by record.
 * - Otherwise only journaled keys may override missing rows. Existing cards follow
 *   their version, and readings are unioned by id.
 * Returns the merged snapshot and what still has to be written.
 */
export function reconcileSnapshot(userId: string, input: {
  snapshot: RemoteSnapshot;
  local: SyncState;
  journal: Outbox | null;
  established: boolean;
}): { snapshot: RemoteSnapshot; pending: Outbox } {
  const { snapshot, local, journal, established } = input;
  // A signed-in main build had no durable record of failed writes. Treat its
  // progress like a guest import once, retaining the real journal for edits
  // made during this pull and preserving known cloud preferences.
  const legacy = local.legacyUnjournaled;
  const source = legacy ? { ...local, ...normalizedLocalIds(local) } : local;
  const rows = (slice: SyncSlice) => rowsForSlice(userId, slice, source);
  /** This device changed the record and the cloud has not confirmed it yet. */
  const journaledKey = (slice: SyncSlice) => (mine: KeyedRow): boolean => isJournaled(journal, slice, mine.key);
  const importKey = (slice: SyncSlice) => (mine: KeyedRow): boolean => legacy || isJournaled(journal, slice, mine.key);
  const always = (): boolean => true;
  const mergePending = (slice: "langs" | "wordStatus" | "doneByDate") =>
    (remote: Record<string, unknown>, mine: Record<string, unknown>) => {
      const base = journal?.[slice]?.upsert.find((item) => item.key === remoteRowKey(slice, mine))?.base;
      // An established account keeps its preferences when importing guest work.
      const keepSettings = slice === "langs" && ((!journal && established) || (legacy && !base));
      return mergeProgress(slice, remote, mine, keepSettings ? mine : base);
    };

  const merged: RemoteSnapshot = {
    profile: snapshot.profile,
    langs: mergeRows("langs", rows("langs"), snapshot.langs, journal, { keepLocalOnly: importKey("langs"), keep: importKey("langs"), combine: mergePending("langs") }),
    words: mergeRows("wordStatus", rows("wordStatus"), snapshot.words, journal, { keepLocalOnly: importKey("wordStatus"), keep: importKey("wordStatus"), combine: mergePending("wordStatus") }),
    cards: mergeRows("cards", rows("cards"), snapshot.cards, journal, { keepLocalOnly: importKey("cards"), keep: (mine, remote) => localIsNewerCard(mine.row, remote) }),
    mnemonics: mergeRows("userMnemonics", rows("userMnemonics"), snapshot.mnemonics, journal, { keepLocalOnly: importKey("userMnemonics"), keep: journaledKey("userMnemonics") }),
    customWords: mergeRows("customWords", rows("customWords"), snapshot.customWords, journal, { keepLocalOnly: importKey("customWords"), keep: journaledKey("customWords") }),
    texts: mergeRows("library", rows("library"), snapshot.texts, journal, { keepLocalOnly: always, keep: journaledKey("library") }),
    activity: mergeRows("doneByDate", rows("doneByDate"), snapshot.activity, journal, { keepLocalOnly: importKey("doneByDate"), keep: importKey("doneByDate"), combine: mergePending("doneByDate") }),
  };
  if (snapshot.profile) {
    const remote = snapshot.profile as unknown as Record<string, unknown>;
    const mine = profileRow(userId, local) as unknown as Record<string, unknown>;
    const keepProfile = journal ? isJournaled(journal, "profile", "profile") : !established && local.onboarded;
    const base = journal?.profile?.upsert[0]?.base;
    if (base) for (const field of Object.keys(mine)) {
      if (!changed(base[field], mine[field])) mine[field] = remote[field];
    }
    // Whichever side wins the settings, recent topics and seen tips are unioned and onboarding never goes back.
    merged.profile = {
      ...(keepProfile ? mine : remote),
      onboarded: Boolean(snapshot.profile.onboarded || local.onboarded),
      recent_topics: unionStrings(keepProfile ? mine.recent_topics : remote.recent_topics, keepProfile ? remote.recent_topics : mine.recent_topics),
      tips_seen: { ...((remote.tips_seen ?? {}) as Record<string, unknown>), ...((mine.tips_seen ?? {}) as Record<string, unknown>) },
    } as unknown as ProfileRow;
  }
  return { snapshot: merged, pending: pendingChanges(snapshot, merged, journal) };
}

const TABLES: Record<Exclude<SyncSlice, "profile">, keyof RemoteSnapshot> = {
  langs: "langs", wordStatus: "words", cards: "cards", userMnemonics: "mnemonics", customWords: "customWords", library: "texts", doneByDate: "activity",
};

/** Everything in `merged` that differs from the cloud copy, stamped with the revision of the local change. */
function pendingChanges(remote: RemoteSnapshot, merged: RemoteSnapshot, journal: Outbox | null): Outbox {
  const pending: Outbox = {};
  const revOf = (slice: SyncSlice, key: string): number => journalRev(journal, slice, key) ?? Date.now();
  if (remote.profile && merged.profile && !sameFields(merged.profile, remote.profile)) {
    pending.profile = { upsert: [{ key: "profile", rev: revOf("profile", "profile"), base: remote.profile }], remove: [] };
  }
  for (const slice of Object.keys(TABLES) as Exclude<SyncSlice, "profile">[]) {
    const remoteRows = remote[TABLES[slice]] as Record<string, unknown>[];
    const mergedRows = merged[TABLES[slice]] as Record<string, unknown>[];
    const byKey = new Map(remoteRows.map((row) => [remoteRowKey(slice, row), row]));
    const present = new Set(mergedRows.map((row) => remoteRowKey(slice, row)));
    const upsert = mergedRows.filter((row) => {
      const old = byKey.get(remoteRowKey(slice, row));
      return !old || !sameFields(row, old);
    });
    const removed = [...byKey.keys()].filter((key) => !present.has(key));
    const entry: OutboxEntry = { upsert: [], remove: [] };
    for (const row of upsert) {
      const key = remoteRowKey(slice, row);
      const base = slice === "wordStatus" || slice === "langs" ? byKey.get(key) ?? {} : undefined;
      entry.upsert.push({ key, rev: revOf(slice, key), ...(base ? { base } : {}) });
    }
    for (const key of removed) entry.remove.push(journal?.[slice]?.remove.find((e) => e.key === key) ?? { key, rev: Date.now() });
    if (entry.upsert.length || entry.remove.length) pending[slice] = entry;
  }
  return pending;
}

// ---- lifecycle: startup, sign-in, guest data, account switch, sign-out -----

const SNAPSHOT_KEYS = ["legacyUnjournaled", "displayName", "uiLang", "onboarded", "activeLang", "pinnedLang", "anchor", "sessionsPerDay", "silent", "autoAdjust", "reminder", "reminderTime", "furigana", "showStress", "showSilent", "showGender", "fontScale", "recentTopics", "tipsSeen", "langs", "wordStatus", "library", "doneByDate", "cards", "userMnemonics", "customWords", "generatedTexts", "wordMemoryActive", "session"] as const satisfies readonly (keyof AppState)[];

/** A fresh guest dataset that keeps every owner's journal and this device's id. */
export function freshGuest(from: SyncState): Partial<AppState> {
  return { ...useApp.getInitialState(), outbox: from.outbox, deviceId: from.deviceId };
}

/** True when this dataset holds something the cloud does not have yet. */
export function needsSnapshot(state: SyncState): boolean {
  return state.legacyUnjournaled || outboxCount(journalFor(state.outbox, state.ownerId)) > 0
    || Object.keys(state.generatedTexts).length > 0
    || state.session !== null;
}

function savedState(saved: SavedOwner, base: SyncState): SyncState {
  const picked = Object.fromEntries(SNAPSHOT_KEYS.filter((key) => key in saved.state).map((key) => [key, saved.state[key]]));
  return { ...base, ...picked } as SyncState;
}

const savedJournal = (saved: SavedOwner | null): Outbox => saved?.outbox ?? {};

/** Queued review logs are not derived from state, so they are carried over from the journal as they are. */
function withLogs(pending: Outbox, logs: OutboxEntry | undefined): Outbox {
  return logs ? { ...pending, reviewLogs: logs } : pending;
}

export type ReconcilePlan = {
  userId: string;
  mode: "owner" | "guest" | "switch";
  snapshot: RemoteSnapshot;
  pending: Outbox;
  /** The dataset on screen right now, when it belongs to someone else than `userId`. */
  leaving: { owner: string; state: SyncState } | null;
  /** Device-only data (generated texts, a paused session) that comes back with the account. */
  restore: Partial<AppState>;
  settingsChoice: boolean;
};

const PREFERENCE_FIELDS = ["ui_language", "anchor_minutes", "sessions_per_day", "silent_default", "auto_adjust", "reminder", "reminder_time", "furigana", "show_stress", "show_silent", "show_gender", "font_scale"] as const;

/** True when a guest dataset carries preferences that differ from a set-up account's. */
export function preferencesDiffer(local: SyncState, snapshot: RemoteSnapshot): boolean {
  const profile = snapshot.profile;
  if (!profile) return false;
  const mine = profileRow("x", local);
  if (mine.display_name && mine.display_name !== profile.display_name) return true;
  if (PREFERENCE_FIELDS.some((field) => field === "reminder_time"
    ? mine[field] !== profile[field].slice(0, 5) : mine[field] !== profile[field])) return true;
  const remote = new Map(snapshot.langs.map((row) => [String(row.language), row]));
  return languageRows("x", local.langs).some((row) => {
    const theirs = remote.get(String(row.language));
    return theirs && (["mode", "daily_new_limit", "accent_pref"] as const).some((field) => String(row[field] ?? "") !== String(theirs[field] ?? ""));
  });
}

/**
 * Pulls the cloud copy and computes how it merges with what is on this device, without touching the
 * store. `commitReconciliation` applies the result once the caller has checked that the session and the
 * dataset are still the ones the plan was made for.
 */
export async function planReconciliation(userId: string): Promise<ReconcilePlan> {
  const snapshot = await pullUser(userId);
  if (!snapshot.profile) throw new Error("Supabase profile is missing");
  const current = useApp.getState();
  const saved = current.ownerId === userId ? null : loadOwnerSnapshot(userId);
  const established = snapshot.profile.onboarded;

  if (current.ownerId === userId) {
    const journal = journalFor(current.outbox, userId);
    const merged = reconcileSnapshot(userId, { snapshot, local: current, journal, established });
    return { userId, mode: "owner", snapshot: merged.snapshot, pending: withLogs(merged.pending, journal.reviewLogs), leaving: null, restore: {}, settingsChoice: false };
  }

  if (current.ownerId === null) {
    // Guest data was never confirmed: all of it is pending and merges record by record.
    const normalized = { ...current, ...normalizedLocalIds(current) };
    const guest = reconcileSnapshot(userId, { snapshot, local: normalized, journal: null, established });
    const plan: ReconcilePlan = {
      userId,
      mode: "guest",
      snapshot: guest.snapshot,
      pending: guest.pending,
      leaving: { owner: GUEST_OWNER, state: current },
      // What the device keeps for the account returns too (a sign-out with unsynced work), never replacing a session in progress.
      restore: {
        generatedTexts: { ...(saved?.state.generatedTexts as AppState["generatedTexts"] | undefined), ...current.generatedTexts },
        ...(current.session ? {} : saved?.state.session ? { session: saved.state.session as AppState["session"] } : {}),
      },
      settingsChoice: established && current.onboarded && preferencesDiffer(current, snapshot),
    };
    if (!saved) return plan;
    const withSaved = savedState(saved, { ...current, ...plan.restore } as SyncState);
    const back = reconcileSnapshot(userId, { snapshot: guest.snapshot, local: withSaved, journal: savedJournal(saved), established });
    // What still has to be written is measured against the cloud, not against the intermediate result,
    // so the guest's own new records stay pending as well as the account's saved ones.
    return { ...plan, snapshot: back.snapshot, pending: withLogs(pendingChanges(snapshot, back.snapshot, savedJournal(saved)), saved.outbox?.reviewLogs) };
  }

  // Another account's dataset is on screen: keep it under that account, then resume this account's own.
  const local = saved ? savedState(saved, { ...freshGuest(current), deviceId: current.deviceId } as SyncState) : ({ ...freshGuest(current) } as SyncState);
  const merged = reconcileSnapshot(userId, { snapshot, local, journal: savedJournal(saved), established });
  return {
    userId,
    mode: "switch",
    snapshot: merged.snapshot,
    pending: withLogs(merged.pending, saved?.outbox?.reviewLogs),
    leaving: { owner: current.ownerId!, state: current },
    restore: saved
      ? { generatedTexts: (saved.state.generatedTexts as AppState["generatedTexts"] | undefined) ?? {}, ...(saved.state.session ? { session: saved.state.session as AppState["session"] } : {}) }
      : {},
    settingsChoice: false,
  };
}

/**
 * Applies a plan. `apply` must switch journaling off for the duration (the engine does). Nothing changes
 * when a copy that is needed cannot be saved: the caller then throws and the store is left as it was.
 */
export function commitReconciliation(plan: ReconcilePlan, apply: (partial: Partial<AppState>) => void): void {
  if (plan.leaving?.owner !== GUEST_OWNER && plan.leaving && needsSnapshot(plan.leaving.state)) {
    if (!saveOwnerSnapshot(plan.leaving.owner, plan.leaving.state)) throw new Error("Could not keep the previous account's unsynced progress on this device");
  }
  // Preserve imported work independently of whether any preferences differ.
  // A later login from an empty guest must not overwrite that backup.
  if (plan.leaving?.owner === GUEST_OWNER) {
    const guest = plan.leaving.state;
    const keep = guest.onboarded || guest.library.length || guest.cards.length ||
      Object.keys(guest.wordStatus).length || Object.keys(guest.doneByDate).length || needsSnapshot(guest);
    if (keep && !saveOwnerSnapshot(GUEST_OWNER, guest, undefined, { force: true })) {
      throw new Error("Could not save this device's guest progress");
    }
  }
  const state = useApp.getState();
  const outbox: OutboxMap = { ...state.outbox };
  if (outboxCount(plan.pending) > 0) outbox[plan.userId] = plan.pending;
  else delete outbox[plan.userId];
  if (plan.mode === "guest") delete outbox[GUEST_OWNER];
  apply({
    ...(plan.mode === "switch" ? freshGuest(state) : {}),
    ...localFromRemote(plan.userId, plan.snapshot, plan.mode === "switch" ? {} : state.doneByDate),
    ...plan.restore,
    ownerId: plan.userId,
    // Commit the one-time import and its retry journal in the same persisted write.
    legacyUnjournaled: false,
    outbox,
    settingsChoice: plan.settingsChoice || (plan.mode === "owner" ? Boolean(state.settingsChoice) : false),
  });
  if (plan.mode !== "owner") consumeOwnerSnapshot(plan.userId);
}

/** Apply only confirmations for the exact edit still in the store. Never
 * replay an old GET, PATCH or insert over a rating made while it was in flight. */
export function confirmedState(userId: string, state: SyncState, outcome: PushOutcome): Partial<AppState> {
  const journal = journalFor(state.outbox, userId);
  const patch: Partial<AppState> = {};
  const activity = new Map(activityRows(userId, state.doneByDate).map((row) => [remoteRowKey("doneByDate", row), row as Record<string, unknown>]));
  let activityChanged = false;
  for (const { slice, item, winner, kind } of outcome.confirmed ?? []) {
    if (!winner || !journal[slice]?.[kind].some((e) => e.key === item.key && e.rev === item.rev)) continue;
    if (item.row && sameFields(item.row, winner)) continue;
    if (slice === "cards") {
      const card = remoteCardToLocal(winner);
      patch.cards = [...(patch.cards ?? state.cards).filter((c) => c.id !== card.id), card];
    } else if (slice === "langs") {
      const lang = languageFromRow(winner);
      const langs = patch.langs ?? state.langs;
      patch.langs = langs.some((l) => l.code === lang.code) ? langs.map((l) => l.code === lang.code ? lang : l) : [...langs, lang];
    } else if (slice === "wordStatus") {
      const custom = state.customWords.find((word) => word.id === winner.word_id && word.lang === winner.language);
      const key = custom?.sourceWordId ? `${winner.language}:${custom.sourceWordId}` : item.key;
      patch.wordStatus = { ...(patch.wordStatus ?? state.wordStatus), [key]: winner.status as WordStatus };
    } else {
      activity.set(item.key, winner);
      activityChanged = true;
    }
  }
  if (activityChanged) patch.doneByDate = mergeLocalChatCounts(activityFromRows([...activity.values()]), state.doneByDate);
  const outbox = { ...state.outbox, [userId]: acknowledge(journal, outcome) };
  if (!outboxCount(outbox[userId])) delete outbox[userId];
  return { ...patch, outbox };
}

export function reportSyncError(error: unknown) {
  console.warn("Supabase sync failed", error);
  if (typeof window !== "undefined") window.dispatchEvent(new Event(SYNC_ERROR_EVENT));
}
