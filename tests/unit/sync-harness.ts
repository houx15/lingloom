// Shared pieces for the sync tests: a seeded "studied" state, the two learner actions that matter
// (rating a card, finishing a reading) done the way the app does them, and launch/relaunch of the engine.
import { createEmptyCard, Rating, review, timestamp, type Grade } from "@/lib/core/fsrs";
import { journalReviewLog, type SyncState } from "@/lib/sync";
import { createSyncEngine, type SyncEngine, type SyncStatus } from "@/lib/syncEngine";
import { nextRev, useApp, type AppState, type LibraryEntry, type StoredCard } from "@/lib/store";
import type { FakeSupabase } from "./fakeSupabase";
import type { ProfileRow } from "@/lib/sync";

export const USER = "11111111-1111-4111-8111-111111111111";
export const OTHER = "22222222-2222-4222-8222-222222222222";
export const TEXT_COFFEE = "33333333-3333-4333-8333-333333333333";
export const TEXT_CAT = "44444444-4444-4444-8444-444444444444";
// "Today" on the machine running the tests: the app stamps activity with the real local date.
const today = new Date();
export const DAY = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
export const T0 = Date.parse(`${DAY}T00:30:00.000Z`);
const MINUTE = 60_000;

export const text = (id: string, textId: string, topic: string, at: number): LibraryEntry =>
  ({ id, textId, lang: "ja", topic, date: new Date(at).toISOString().slice(0, 10), theme: 6, newWords: 5, series: 1, rev: at, dev: "seed" });

export function card(wordId: string, type: StoredCard["type"], at = T0): StoredCard {
  return { id: `ja:${type}:${wordId}`, lang: "ja", wordId, type, lapses: 0, card: review(createEmptyCard(new Date(at)), Rating.Good, new Date(at)), rev: at, dev: "seed" };
}

/** A state with a finished coffee reading: one text, five words, five cards, ten minutes. */
export function studied(overrides: Partial<SyncState> = {}): SyncState {
  const words = ["chikaku", "mise", "kissaten", "yomu", "daisuki"];
  const types = ["R2", "K", "R3", "K", "R1"] as const;
  return {
    ...useApp.getState(),
    ownerId: null,
    onboarded: true,
    deviceId: "device-a",
    langs: [{ code: "ja", mode: "main", dailyLimit: 10, theme: 6 }],
    wordStatus: Object.fromEntries(words.map((word) => [`ja:${word}`, "learning" as const])),
    cards: words.map((word, index) => card(word, types[index]!)),
    library: [text(TEXT_COFFEE, "ja-coffee", "咖啡", T0)],
    doneByDate: { [DAY]: { A: ["ja"], B: ["ja"], minutes: 10, minutesByLang: { ja: 10 }, newWordsByLang: { ja: 5 }, reviewsByLang: { ja: 5 }, reviewsOkByLang: { ja: 5 } } },
    ...overrides,
  };
}

/** Copies a state into the cloud as if it had been synced for `userId`. */
export function seedCloud(fake: FakeSupabase, userId: string, state: SyncState, profile: Partial<ProfileRow> = {}) {
  const db = fake.db(userId);
  db.profile = {
    user_id: userId, display_name: state.displayName, ui_language: state.uiLang, onboarded: state.onboarded, active_language: state.activeLang, pinned_language: null,
    anchor_minutes: state.anchor, sessions_per_day: state.sessionsPerDay, silent_default: state.silent, auto_adjust: state.autoAdjust, reminder: state.reminder, reminder_time: state.reminderTime,
    furigana: state.furigana, show_stress: state.showStress, show_silent: state.showSilent, show_gender: state.showGender, font_scale: state.fontScale, recent_topics: [], tips_seen: {}, ...profile,
  } as ProfileRow;
  db.langs = state.langs.map((lang) => ({ user_id: userId, language: lang.code, mode: lang.mode, daily_new_limit: lang.dailyLimit, theme_no: lang.theme, accent_pref: lang.accent ?? null }));
  db.words = Object.entries(state.wordStatus).map(([key, status]) => { const [language, ...rest] = key.split(":"); return { user_id: userId, language, word_id: rest.join(":"), status, marked_known: status === "mastered", lapses: 0, source_text_id: null, source_idx: null }; });
  db.cards = state.cards.map((stored) => ({ user_id: userId, language: stored.lang, word_id: stored.wordId, card_type: stored.type, fsrs_state: JSON.parse(JSON.stringify(stored.card)), due_at: new Date(stored.card.due).toISOString(), lapses: stored.lapses, payload: { rev: stored.rev ?? 0, dev: stored.dev ?? "" } }));
  db.texts = state.library.map((entry) => ({ id: entry.id, user_id: userId, language: entry.lang, theme_no: entry.theme, topic: entry.topic, sample_text_id: entry.textId, saved_at: `${entry.date}T00:00:00.000Z`, new_word_count: entry.newWords, created_at: new Date(entry.rev ?? T0).toISOString() }));
  db.activity = Object.entries(state.doneByDate).map(([date, day]) => ({ user_id: userId, date, language: "ja", kinds: ["A", "B"], minutes: day.minutes ?? 0, sessions: 2, new_words: day.newWordsByLang?.ja ?? 0, reviews: day.reviewsByLang?.ja ?? 0, reviews_ok: day.reviewsOkByLang?.ja ?? 0 }));
}

/** Rates a card the way the review screen does: new schedule, version stamp, activity count, queued log. */
export function rate(wordId: string, type: StoredCard["type"], grade: Grade, at: number): StoredCard {
  const state = useApp.getState();
  const existing = state.cards.find((item) => item.lang === "ja" && item.wordId === wordId && item.type === type);
  const updated: StoredCard = {
    id: `ja:${type}:${wordId}`, lang: "ja", wordId, type,
    lapses: (existing?.lapses ?? 0) + (grade === Rating.Again ? 1 : 0),
    card: review(existing?.card ?? createEmptyCard(new Date(at)), grade, new Date(at)),
    rev: nextRev(existing?.rev ?? timestamp(existing?.card.last_review), at),
    dev: state.deviceId,
  };
  state.set({ cards: [...state.cards.filter((item) => !(item.wordId === wordId && item.type === type)), updated] });
  state.recordReview("ja", grade !== Rating.Again);
  const owner = useApp.getState().ownerId;
  if (owner) {
    useApp.setState({ outbox: journalReviewLog(useApp.getState().outbox, owner, { user_id: owner, language: "ja", card_type: type, target_id: wordId, rating: grade, elapsed_ms: 1200, reviewed_at: new Date(at).toISOString() }, at) });
  }
  return updated;
}

/** Finishes a reading the way the session's last step does: library entry, words to learn, minutes. */
export function finishReading(entry: LibraryEntry, words: string[], minutes: number) {
  const state = useApp.getState();
  state.set({ wordStatus: { ...state.wordStatus, ...Object.fromEntries(words.map((word) => [`ja:${word}`, "learning" as const])) } });
  state.addLibrary(entry);
  state.markDone("A", minutes, "ja");
  state.recordNewWords("ja", words.length);
}

export const apply = (state: SyncState) => useApp.setState(state);

/** A fresh engine on the current store (a page that is already loaded). `settle: false` returns while its first pull is still running. */
export async function launch(fake: FakeSupabase, statuses: SyncStatus[] = [], { settle = true } = {}): Promise<SyncEngine> {
  const engine = createSyncEngine({ auth: fake.client!.auth as never, onStatus: (status) => statuses.push(status), onError: () => undefined });
  await engine.start();
  if (settle) await engine.idle();
  return engine;
}

/** What a reload does: the store is re-read from storage (JSON) and a new engine starts. */
export async function relaunch(fake: FakeSupabase, engine: SyncEngine | null, statuses?: SyncStatus[]): Promise<SyncEngine> {
  engine?.stop();
  const saved: Partial<AppState> = JSON.parse(JSON.stringify(useApp.getState()));
  useApp.setState({ ...useApp.getInitialState(), ...saved } as Partial<AppState>);
  // No status list means "wait for the first pull"; a list means "return at once, the pull may hang".
  return statuses ? launch(fake, statuses, { settle: false }) : launch(fake);
}

/** Last review time of a local card; after a reload the field is a string, as in the browser. */
export const lastReview = (wordId: string, type: string): number | undefined => {
  const value = useApp.getState().cards.find((item) => item.wordId === wordId && item.type === type)?.card.last_review as string | Date | undefined;
  return value ? new Date(value).getTime() : undefined;
};

export { MINUTE, Rating };
