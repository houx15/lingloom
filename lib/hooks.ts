"use client";
import { useMemo } from "react";
import { todayKey, useApp } from "./store";
import { BASE_STATS, buildActivity } from "./mockStats";
import { THEMES } from "./content/themes";
import { LANG_META } from "./content";
import { reviewCardBudget, estimateMinutes } from "./core/sizing";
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
  const done = useApp((s) => s.doneByDate[todayKey()]);
  const langs = useApp((s) => s.langs);
  return useMemo(() => buildActivity(364, done?.minutes ?? 0, langs.map((l) => l.code)), [done?.minutes, langs]);
}

export function useStats(code: LangCode) {
  const anchor = useApp((s) => s.anchor);
  const done = useApp((s) => s.doneByDate[todayKey()]);
  const base = BASE_STATS[code];
  const due = done?.B ? 0 : base.due;
  const budget = reviewCardBudget(anchor);
  const sessionCards = Math.min(due, budget);
  return { ...base, due, sessionCards, dueMinutes: estimateMinutes(sessionCards), done: done ?? {} };
}
