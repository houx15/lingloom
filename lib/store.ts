"use client";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { GeneratedText, LangCode, Mode, UiLang, WordStatus } from "./types";
import type { Anchor } from "./core/sizing";
import { CURRENT_THEME } from "./content/themes";
import { localDateKey } from "./core/stats";
import type { Card } from "./core/fsrs";
import type { L10n } from "./types";
import { newId } from "./id";

export type LangState = { code: LangCode; mode: Mode; dailyLimit: number; theme: number; accent?: "latam" | "spain" };

export type SessionStep = "generating" | "reading" | "grammar" | "words" | "output" | "done";
export type GenerationStatus = "ok" | "fallback" | "rejected" | "failed" | "unavailable";
export type GenerationFailureKind = "unavailable" | "rate_limited" | "failed" | "error";
export type ActiveSession = {
  lang: LangCode;
  textId: string;
  topic: string;
  themeNo: number;
  genre: string;
  step: SessionStep;
  startedAt: number;
  /** Study time in ms counted only while the page was visible, plus when the current visible stretch began. */
  activeMs?: number;
  resumedAt?: number;
  /** The fallback is a sample text the learner has already finished. */
  reread?: boolean;
  genAttempt?: number;
  exerciseIdx: number;
  correct: number;
  output?: string;
  saved?: boolean;
  newCount?: number;
  seriesSummary?: string;
  generationStatus?: GenerationStatus;
  failureKind?: Exclude<GenerationFailureKind, "unavailable">;
  fallbackReason?: string;
};

/**
 * `rev` is a monotonic version: the time (ms) the record was last changed on a device, never lower than
 * its previous value on that device; `dev` is the device that made the change. Merges keep the newer record.
 */
export type Versioned = { rev?: number; dev?: string };
export type LibraryEntry = Versioned & { id: string; textId: string; lang: LangCode; topic: string; date: string; theme: number; newWords: number; series?: number };

export type StoredCard = Versioned & { id: string; lang: LangCode; wordId: string; type: "R1" | "R2" | "R3" | "K" | "G" | "E"; lapses: number; card: Card };
export type CustomWord = {
  id: string;
  sourceWordId?: string;
  origin?: "manual" | "generated";
  lang: LangCode;
  s: string;
  lemma?: string;
  reading?: string;
  gloss?: string;
  pos?: L10n;
  sourceSentence?: string;
  addedAt: number;
};

export type SyncSlice = "profile" | "langs" | "wordStatus" | "cards" | "userMnemonics" | "customWords" | "library" | "doneByDate";
/**
 * The journal: local changes the cloud has not confirmed yet, per slice and row key, each stamped with
 * the revision (`rev`) of the change. It is persisted with the state and only cleared after a successful
 * write, so a failed write or a killed page never loses work. `reviewLogs` carries the rows themselves.
 */
export type JournalEntry = {
  key: string;
  rev: number;
  row?: Record<string, unknown>;
  /** Original editable fields, for distinguishing a deliberate change from a stale copy. */
  base?: Record<string, unknown>;
};
export type OutboxEntry = { upsert: JournalEntry[]; remove: JournalEntry[] };
export type OutboxKey = SyncSlice | "reviewLogs";
export type Outbox = Partial<Record<OutboxKey, OutboxEntry>>;
/** One journal per dataset owner: the account's user id, or "guest". A journal stays with its owner across sign-out. */
export type OutboxMap = Record<string, Outbox>;
export const GUEST_OWNER = "guest";

/** Next version of a record: the current time, but always above the previous one (clocks can go back). */
export function nextRev(previous: number | undefined, now: number = Date.now()): number {
  return Math.max(now, (previous ?? 0) + 1);
}

export type DoneByDate = {
  A?: LangCode[];
  B?: LangCode[];
  C?: LangCode[];
  minutes?: number;
  minutesByLang?: Partial<Record<LangCode, number>>;
  reviewsByLang?: Partial<Record<LangCode, number>>;
  reviewsOkByLang?: Partial<Record<LangCode, number>>;
  newWordsByLang?: Partial<Record<LangCode, number>>;
  chatsByLang?: Partial<Record<LangCode, number>>;
};

export type AppState = {
  ownerId: string | null;
  /** Main predates the journal. Import this owner's unconfirmed progress once. */
  legacyUnjournaled: boolean;
  onboarded: boolean;
  uiLang: UiLang;
  displayName: string;
  langs: LangState[];
  activeLang: LangCode;
  pinnedLang?: LangCode;
  anchor: Anchor;
  sessionsPerDay: number;
  silent: boolean;
  autoAdjust: boolean;
  reminder: boolean;
  reminderTime: string;
  furigana: "all" | "new" | "none";
  showStress: boolean;
  showSilent: boolean;
  showGender: boolean;
  fontScale: number;
  wordStatus: Record<string, WordStatus>;
  library: LibraryEntry[];
  recentTopics: string[];
  session: ActiveSession | null;
  doneByDate: Record<string, DoneByDate>;
  feedback: Record<string, "up" | "down">;
  flagged: string[];
  cards: StoredCard[];
  userMnemonics: Record<string, string>;
  customWords: CustomWord[];
  generatedTexts: Record<string, GeneratedText>;
  wordMemoryActive: boolean;
  tipsSeen: Record<string, boolean>;
  outbox: OutboxMap;
  /** Stable id of this browser or installed app, used to break ties between equally new records. */
  deviceId: string;
  /** Set after a guest dataset merged into a set-up account whose preferences differ; the Me page offers the choice. */
  settingsChoice?: boolean;
  set: (p: Partial<AppState>) => void;
  setSession: (p: Partial<ActiveSession> | null) => void;
  markDone: (type: "A" | "B" | "C", minutes: number, lang: LangCode) => void;
  recordReview: (lang: LangCode, ok: boolean) => void;
  recordNewWords: (lang: LangCode, n: number) => void;
  recordChat: (lang: LangCode) => void;
  setWordStatus: (lang: LangCode, id: string, s: WordStatus) => void;
  addCustomWord: (word: Omit<CustomWord, "id" | "addedAt">) => void;
  upsertGeneratedWord: (word: Omit<CustomWord, "addedAt">) => void;
  addGeneratedText: (text: GeneratedText) => void;
  updateCustomWord: (id: string, gloss: string) => void;
  removeCustomWord: (id: string) => void;
  addLibrary: (e: LibraryEntry) => void;
  addTopic: (t: string) => void;
  rate: (key: string, v: "up" | "down") => void;
  seeTip: (k: string) => void;
  reset: () => void;
};

export const todayKey = () => localDateKey(new Date());

const initial = {
  ownerId: null,
  legacyUnjournaled: false,
  onboarded: false,
  uiLang: "zh" as UiLang,
  displayName: "",
  langs: [] as LangState[],
  activeLang: "ja" as LangCode,
  pinnedLang: undefined,
  anchor: 10 as Anchor,
  sessionsPerDay: 1,
  silent: false,
  autoAdjust: true,
  reminder: false,
  reminderTime: "20:30",
  furigana: "all" as const,
  showStress: true,
  showSilent: true,
  showGender: true,
  fontScale: 1,
  wordStatus: {},
  library: [] as LibraryEntry[],
  recentTopics: [] as string[],
  session: null,
  doneByDate: {},
  feedback: {},
  flagged: [] as string[],
  cards: [] as StoredCard[],
  userMnemonics: {},
  customWords: [] as CustomWord[],
  generatedTexts: {} as Record<string, GeneratedText>,
  wordMemoryActive: false,
  tipsSeen: {},
  outbox: {},
  deviceId: newId(),
};

export function appendGeneratedText(
  generatedTexts: Record<string, GeneratedText>,
  text: GeneratedText,
): Record<string, GeneratedText> {
  const newest = [
    text,
    ...Object.values(generatedTexts).filter((existing) => existing.id !== text.id),
  ].slice(0, 30);
  return Object.fromEntries(newest.map((item) => [item.id, item]));
}

export const useApp = create<AppState>()(
  persist(
    (set) => ({
      ...initial,
      set: (p) => set(p),
      setSession: (p) =>
        set((s) => ({ session: p === null ? null : ({ ...(s.session ?? {}), ...p } as ActiveSession) })),
      markDone: (type, minutes, lang) =>
        set((s) => {
          const k = todayKey();
          const cur = s.doneByDate[k] ?? {};
          const langs = Array.isArray(cur[type]) ? cur[type]! : [];
          return {
            doneByDate: {
              ...s.doneByDate,
              [k]: {
                ...cur,
                [type]: langs.includes(lang) ? langs : [...langs, lang],
                minutes: (cur.minutes ?? 0) + minutes,
                minutesByLang: { ...cur.minutesByLang, [lang]: (cur.minutesByLang?.[lang] ?? 0) + minutes },
              },
            },
          };
        }),
      recordReview: (lang, ok) =>
        set((s) => {
          const k = todayKey();
          const cur = s.doneByDate[k] ?? {};
          return {
            doneByDate: {
              ...s.doneByDate,
              [k]: {
                ...cur,
                reviewsByLang: {
                  ...cur.reviewsByLang,
                  [lang]: (cur.reviewsByLang?.[lang] ?? 0) + 1,
                },
                ...(ok
                  ? {
                    reviewsOkByLang: {
                      ...cur.reviewsOkByLang,
                      [lang]: (cur.reviewsOkByLang?.[lang] ?? 0) + 1,
                    },
                  }
                  : {}),
              },
            },
          };
        }),
      recordNewWords: (lang, n) =>
        set((s) => {
          const k = todayKey();
          const cur = s.doneByDate[k] ?? {};
          return {
            doneByDate: {
              ...s.doneByDate,
              [k]: {
                ...cur,
                newWordsByLang: {
                  ...cur.newWordsByLang,
                  [lang]: (cur.newWordsByLang?.[lang] ?? 0) + n,
                },
              },
            },
          };
        }),
      recordChat: (lang) =>
        set((s) => {
          const k = todayKey();
          const cur = s.doneByDate[k] ?? {};
          return {
            doneByDate: {
              ...s.doneByDate,
              [k]: {
                ...cur,
                chatsByLang: {
                  ...cur.chatsByLang,
                  [lang]: (cur.chatsByLang?.[lang] ?? 0) + 1,
                },
              },
            },
          };
        }),
      setWordStatus: (lang, id, st) => set((s) => {
        const key = `${lang}:${id}`;
        if (
          st === "new" &&
          s.customWords.some((word) =>
            word.lang === lang && word.sourceWordId === id && word.origin === "generated"
          )
        ) {
          const wordStatus = { ...s.wordStatus };
          delete wordStatus[key];
          return {
            wordStatus,
            customWords: s.customWords.filter((word) =>
              word.lang !== lang || word.sourceWordId !== id || word.origin !== "generated"
            ),
          };
        }
        return { wordStatus: { ...s.wordStatus, [key]: st } };
      }),
      addCustomWord: (word) => set((s) => ({
        customWords: [
          ...s.customWords,
          { ...word, id: newId(), addedAt: Date.now() },
        ],
      })),
      upsertGeneratedWord: (word) => set((s) => {
        const lemma = (word.lemma ?? word.s).normalize("NFC").toLowerCase();
        const existing = s.customWords.find((item) =>
          item.lang === word.lang &&
          (item.lemma ?? item.s).normalize("NFC").toLowerCase() === lemma
        );
        if (existing) {
          return word.sourceWordId && existing.sourceWordId !== word.sourceWordId
            ? {
              customWords: s.customWords.map((item) =>
                item.id === existing.id ? { ...item, sourceWordId: word.sourceWordId } : item
              ),
            }
            : {};
        }
        return {
          customWords: [
            ...s.customWords,
            { ...word, origin: "generated", id: newId(), addedAt: Date.now() },
          ],
        };
      }),
      addGeneratedText: (text) => set((s) => ({
        generatedTexts: appendGeneratedText(s.generatedTexts, text),
      })),
      updateCustomWord: (id, gloss) => set((s) => ({ customWords: s.customWords.map((word) => word.id === id ? { ...word, gloss } : word) })),
      removeCustomWord: (id) => set((s) => ({ customWords: s.customWords.filter((word) => word.id !== id) })),
      addLibrary: (e) => set((s) => {
        const now = Date.now();
        return { library: [{ ...e, id: newId(), rev: nextRev(undefined, now), dev: s.deviceId }, ...s.library] };
      }),
      addTopic: (t) => set((s) => ({ recentTopics: [t, ...s.recentTopics.filter((x) => x !== t)].slice(0, 20) })),
      rate: (key, v) => set((s) => ({ feedback: { ...s.feedback, [key]: v } })),
      seeTip: (k) => set((s) => ({ tipsSeen: { ...s.tipsSeen, [k]: true } })),
      reset: () => set({ ...initial }),
    }),
    {
      name: "lingloom-v1",
      storage: createJSONStorage(() => localStorage),
      version: 1,
      migrate: (persisted, version) => {
        // The pre-release journal build also wrote version 0, but had a device
        // id. Its clean rows must still follow the cloud, including deletions.
        const saved = persisted as AppState;
        if (version === 0 && saved.ownerId && !saved.deviceId) {
          return { ...saved, legacyUnjournaled: true };
        }
        return saved;
      },
    },
  ),
);

export const defaultLang = (code: LangCode, mode: Mode = "main"): LangState => ({
  code,
  mode,
  dailyLimit: 10,
  theme: CURRENT_THEME[code],
  accent: code === "es" ? "latam" : undefined,
});
