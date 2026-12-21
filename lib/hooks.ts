"use client";
import { useMemo } from "react";
import { useApp } from "./store";
import { activityFromDone, langStats, localDateKey } from "./core/stats";
import { useNow } from "./useNow";
import { CAN_DO, THEMES } from "./content/themes";
import { LANG_META } from "./content";
import type { LangCode } from "./types";

export function useActive() {
  const langs = useApp((s) => s.langs);
  const activeLang = useApp((s) => s.activeLang);
  const ui = useApp((s) => s.uiLang);
  const st = langs.find((l) => l.code === activeLang) ?? langs[0] ?? { code: "ja" as LangCode, mode: "main" as const, dailyLimit: 10, theme: 6 };
  const theme = THEMES[st.code][st.theme - 1];
  return { st, code: st.code, theme, langName: LANG_META[st.code].name[ui], ui };
}

export function useActivity() {
  const doneByDate = useApp((s) => s.doneByDate);
  const today = localDateKey(useNow());
  return useMemo(
    () => activityFromDone(doneByDate, 364, new Date(`${today}T00:00:00.000Z`)),
    [doneByDate, today],
  );
}

export function useStats(code: LangCode) {
  const anchor = useApp((s) => s.anchor);
  const cards = useApp((s) => s.cards);
  const customWords = useApp((s) => s.customWords);
  const doneByDate = useApp((s) => s.doneByDate);
  const langs = useApp((s) => s.langs);
  const library = useApp((s) => s.library);
  const silent = useApp((s) => s.silent);
  const wordStatus = useApp((s) => s.wordStatus);
  const now = useNow();
  const today = localDateKey(now);
  return useMemo(() => {
    const state = { anchor, cards, customWords, doneByDate, langs, library, silent, wordStatus, canDo: CAN_DO };
    const stats = langStats(code, state, new Date(`${today}T00:00:00.000Z`), now);
    const day = doneByDate[today];
    const has = (kind: "A" | "B" | "C") => Array.isArray(day?.[kind]) && day[kind]!.includes(code);
    return {
      ...stats,
      done: { A: has("A"), B: has("B"), C: has("C"), minutes: day?.minutes ?? 0 },
    };
  }, [anchor, cards, code, customWords, doneByDate, langs, library, now, silent, today, wordStatus]);
}
