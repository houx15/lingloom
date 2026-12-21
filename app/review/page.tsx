"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import clsx from "clsx";
import { Brain, RotateCcw } from "lucide-react";
import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { Button, Card, Chip, Pill, SectionTitle } from "@/components/ui";
import { Mascot } from "@/components/Mascot";
import { WordSheet } from "@/components/WordSheet";
import { useApp } from "@/lib/store";
import { useActive, useStats } from "@/lib/hooks";
import { WORDS } from "@/lib/content";
import { useL } from "@/lib/l10n";
import { LANG_FONT } from "@/lib/langStyle";
import type { Word, WordStatus } from "@/lib/types";

export default function Review() {
  const t = useTranslations("review");
  const router = useRouter();
  const L = useL();
  const app = useApp();
  const { code, langName, st } = useActive();
  const stats = useStats(code);
  const [filter, setFilter] = useState<WordStatus | "all">("all");
  const [word, setWord] = useState<Word | null>(null);
  const words = useMemo(() => Object.values(WORDS[code]).map((w) => ({ w, s: app.wordStatus[`${code}:${w.id}`] ?? w.status })), [code, app.wordStatus]);
  const memoryCount = words.filter((item) => item.s === "learning").length + app.customWords.filter((word) => word.lang === code && word.gloss?.trim()).length;
  const shown = words.filter((x) => filter === "all" || x.s === filter);
  const light = st.mode === "light";
  // Error cards have no generator yet; only learners who already have one see the type.
  const hasErrorCards = app.cards.some((card) => card.lang === code && card.type === "E");

  return (
    <div>
      <TopBar where={t("where", { lang: langName })} />
      <div className="px-5">
        {light ? (
          <Card className="text-center">
            <Mascot mood="rest" size={80} className="mx-auto" />
            <p className="mt-2 font-semibold">{t("lightTitle")}</p>
            <p className="mt-1 text-sm text-ink-2">{t("lightSub")}</p>
            <Button block variant="secondary" className="mt-3" onClick={() => app.set({ langs: app.langs.map((l) => (l.code === code ? { ...l, mode: "main" } : l)) })}>{t("toMain")}</Button>
          </Card>
        ) : stats.due === 0 ? (
          <Card className="text-center">
            <Mascot mood="rest" size={80} className="mx-auto" />
            <p className="mt-2 font-semibold">{t("noneTitle")}</p>
            <p className="mt-1 text-sm text-ink-2">{t("noneSub")}</p>
            <Button block variant="secondary" className="mt-3" onClick={() => router.push("/learn")}>{t("goLearn")}</Button>
          </Card>
        ) : (
          <Card className="p-5">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sound-soft text-sound-ink"><RotateCcw size={22} /></span>
              <div>
                <p className="text-xl font-bold">{t("dueN", { n: stats.sessionCards })}</p>
                <p className="text-xs text-ink-3">{t("dueSub", { m: stats.dueMinutes, total: stats.due })}</p>
              </div>
            </div>
            <Button block tone="sound" className="mt-4" onClick={() => router.push("/review/run")}>{t("start")}</Button>
          </Card>
        )}

        <SectionTitle>{t("types")}</SectionTitle>
        <div className="flex flex-wrap gap-1.5">
          {(["R1", "R2", "R3", ...(code === "ja" ? ["K"] : ["G"]), ...(hasErrorCards ? ["E"] : [])] as const).map((k) => (
            <Pill key={k} tone={k === "E" ? "output" : k === "R2" ? "sound" : "vocab"}>{t(`type_${k}`)}</Pill>
          ))}
        </div>

        <Link href="/words" className="mt-4 flex min-h-16 items-center gap-3 rounded-card bg-vocab-soft p-4 text-vocab-ink shadow-card">
          <Brain size={22} />
          <span className="flex-1 font-semibold">{t("memoryTitle")}</span>
          <span className="text-sm">{t("memoryCount", { n: memoryCount })}</span>
        </Link>

        <SectionTitle>{t("myWords", { n: words.length })}</SectionTitle>
        <div className="mb-3 flex gap-2">
          {(["all", "new", "learning", "mastered"] as const).map((f) => (
            <Chip key={f} active={filter === f} onClick={() => setFilter(f)}>{t(`f_${f}`)}</Chip>
          ))}
        </div>
        <div className="divide-y divide-line rounded-card bg-surface shadow-card">
          {shown.map(({ w, s }) => (
            <button key={w.id} onClick={() => setWord(w)} className="flex min-h-13 w-full items-center gap-3 px-4 py-2 text-left">
              <span className={clsx("flex-1 font-medium", LANG_FONT[code])}>{w.lemma}</span>
              <span className="text-sm text-ink-2">{L(w.gloss)}</span>
              <span className={clsx("h-2 w-2 rounded-full", s === "new" ? "bg-output" : s === "learning" ? "bg-sound" : "bg-vocab")} aria-label={t(`f_${s}`)} />
            </button>
          ))}
        </div>
      </div>
      <WordSheet word={word} lang={code} onClose={() => setWord(null)} />
    </div>
  );
}
