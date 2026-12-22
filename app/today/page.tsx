"use client";
import { useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowRight, BookOpen, Check, MessageCircle, Minus, Pin, RotateCcw, Sparkles } from "lucide-react";
import clsx from "clsx";
import { Button, Card, Pill, Progress, Ring, SectionTitle } from "@/components/ui";
import { WeekStrip } from "@/components/Heatmap";
import { useApp } from "@/lib/store";
import { useActive, useActivity, useStats } from "@/lib/hooks";
import { recommendSession, suggestLanguage } from "@/lib/core/recommend";
import { advanceTheme, canAdvanceTheme } from "@/lib/core/advance";
import { streakFor, themeProgress } from "@/lib/core/stats";
import { LANG_META } from "@/lib/content";
import { THEMES } from "@/lib/content/themes";
import { LANG_SOFT } from "@/lib/langStyle";
import { Mascot } from "@/components/Mascot";
import { useL } from "@/lib/l10n";
import { useNow } from "@/lib/useNow";
import { localDateKey } from "@/lib/core/stats";
import { CloudOff } from "lucide-react";
import { useAuth } from "@/components/SyncProvider";

export default function Today() {
  const t = useTranslations("today");
  const tc = useTranslations("common");
  const router = useRouter();
  const L = useL();
  const app = useApp();
  const { phase, unsynced } = useAuth();
  const now = useNow();
  const { code, theme, st } = useActive();
  const maxTheme = THEMES[code].length;
  const stats = useStats(code);
  const activity = useActivity();
  const streak = useMemo(() => streakFor(app.doneByDate, "all", now), [app.doneByDate, now]);
  const mains = app.langs.filter((l) => l.mode === "main").map((l) => l.code);
  const dayIndex = Math.floor(now.getTime() / 86400000);
  const suggested = suggestLanguage(mains, dayIndex, app.pinnedLang);
  const rec = recommendSession({ dueReviewMinutes: stats.dueMinutes, anchorMinutes: app.anchor, doneToday: { A: !!stats.done.A, B: !!stats.done.B }, dueRemaining: stats.due });
  const today = localDateKey(now);
  const prog = useMemo(() => themeProgress(code, {
    cards: app.cards,
    customWords: app.customWords,
    doneByDate: app.doneByDate,
    langs: app.langs,
    library: app.library,
    wordStatus: app.wordStatus,
  }, new Date(`${today}T00:00:00.000Z`)), [
    app.cards,
    app.customWords,
    app.doneByDate,
    app.langs,
    app.library,
    app.wordStatus,
    code,
    today,
  ]);
  const adv = canAdvanceTheme(prog);
  const unsyncedNote = phase !== "guest" && phase !== "hydrating" && unsynced > 0 ? t("unsynced", { n: unsynced }) : "";
  const todayMin = stats.done.minutes ?? 0;
  const goal = app.anchor * app.sessionsPerDay;
  const session = app.session;

  const recMeta = {
    A: { icon: BookOpen, tone: "vocab" as const, href: "/learn", minutes: app.anchor },
    B: { icon: RotateCcw, tone: "sound" as const, href: "/review/run", minutes: stats.dueMinutes },
    C: { icon: MessageCircle, tone: "output" as const, href: "/practice", minutes: app.anchor },
  }[rec];
  const RecIcon = recMeta.icon;

  return (
    <div className="px-5 pt-5">
      <header className="flex items-center justify-between">
        <div>
          <p className="text-[13px] text-ink-3">{t("where", { lang: LANG_META[code].name[app.uiLang] })}</p>
          <h1 className="text-2xl font-bold">{t("hello")}</h1>
        </div>
        <Ring value={todayMin / goal} size={52}>
          <span className="text-[11px] font-semibold">{todayMin}<span className="text-ink-3">/{goal}</span></span>
        </Ring>
      </header>
      {unsyncedNote && (
        <p role="status" className="mt-2 flex items-center gap-1.5 text-xs text-near">
          <CloudOff size={14} className="shrink-0" />
          {unsyncedNote}
        </p>
      )}

      {app.langs.length > 1 && (
        <div className="mt-4 flex gap-2 overflow-x-auto">
          {app.langs.map((l) => (
            <button
              key={l.code}
              onClick={() => app.set({ activeLang: l.code })}
              className={clsx("flex min-h-10 shrink-0 items-center gap-1.5 rounded-chip border px-3 text-sm", l.code === code ? "border-ink bg-surface font-semibold" : "border-line text-ink-2")}
            >
              <span className={clsx("flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold", LANG_SOFT[l.code])}>{LANG_META[l.code].flagText}</span>
              {LANG_META[l.code].name[app.uiLang]}
              {l.code === suggested && <Sparkles size={13} className="text-output-ink" aria-label={t("suggested")} />}
              {l.mode === "light" && <Pill>{tc("light")}</Pill>}
            </button>
          ))}
        </div>
      )}

      {session && session.step !== "done" && (
        <Card className="mt-4 flex items-center gap-3" tone="output" onClick={() => router.push("/session")}>
          <Mascot mood="waiting" size={44} />
          <div className="flex-1">
            <p className="font-semibold">{t("resume")}</p>
            <p className="text-xs text-ink-2">{t("resumeSub", { topic: session.topic })}</p>
          </div>
          <ArrowRight size={18} />
        </Card>
      )}

      <Card className="mt-4 p-5">
        <div className="flex items-center gap-2">
          <Pill tone={recMeta.tone}><RecIcon size={12} />{t(`type${rec}`)}</Pill>
          <span className="text-xs text-ink-3">{tc("aboutMinutes", { n: recMeta.minutes })}</span>
        </div>
        <h2 className="mt-3 text-xl font-bold leading-snug">{t(`rec${rec}`)}</h2>
        <p className="mt-1 text-sm text-ink-2">{t(`rec${rec}Sub`, { n: stats.sessionCards })}</p>
        <Button block tone={recMeta.tone} className="mt-4" onClick={() => router.push(recMeta.href)}>
          {t("start")}
          <ArrowRight size={18} />
        </Button>
      </Card>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {(["A", "B", "C"] as const).filter((x) => x !== rec).map((x) => (
          <Link key={x} href={{ A: "/learn", B: "/review/run", C: "/practice" }[x]} className="rounded-2xl bg-surface p-3 text-center text-[13px] text-ink-2 shadow-card">
            {t(`type${x}`)}
          </Link>
        ))}
        <Link href="/intro" className="rounded-2xl bg-surface p-3 text-center text-[13px] text-ink-2 shadow-card">{t("intro")}</Link>
        <Link href="/words" className="rounded-2xl bg-vocab-soft p-3 text-center text-[13px] font-medium text-vocab-ink shadow-card">{t("wordMemory")}</Link>
      </div>

      <SectionTitle action={<Link href="/journey" className="text-xs text-ink-3">{t("seeJourney")}</Link>}>{t("theme")}</SectionTitle>
      <Card tone="grammar">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs text-grammar-ink">{t("themeNo", { n: theme.no, level: theme.level })}</p>
            <p className="mt-0.5 font-semibold">{L(theme.title)}</p>
            <p className={clsx("mt-1 text-xs text-ink-2", code === "ja" && "font-jp")}>{theme.points}</p>
          </div>
          <button aria-label={t("pin")} onClick={() => app.set({ pinnedLang: app.pinnedLang === code ? undefined : code })} className={clsx("flex h-11 w-11 shrink-0 items-center justify-center rounded-full", app.pinnedLang === code ? "bg-grammar-ink text-surface" : "text-grammar-ink")}>
            <Pin size={16} />
          </button>
        </div>
        <div className="mt-3 space-y-2 text-xs">
          <Cond label={t("condTexts", { n: prog.textsDone })} ok={adv.checks.texts} v={prog.textsDone / 3} />
          <Cond label={t("condAcc", { n: Math.round(prog.last10Accuracy * 100) })} ok={adv.checks.accuracy} v={prog.last10Accuracy / 0.8} />
          <Cond label={t("condWords", { n: Math.round(prog.reviewedNewWordRatio * 100) })} ok={adv.checks.words} v={prog.reviewedNewWordRatio / 0.7} />
        </div>
        {adv.ok && st.theme < maxTheme && <Button block variant="secondary" className="mt-3" onClick={() => app.set({ langs: advanceTheme(app.langs, code, maxTheme) })}>{t("advance")}</Button>}
      </Card>

      <SectionTitle>{t("week")}</SectionTitle>
      <Card>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1"><WeekStrip data={activity} lang="all" /></div>
          {streak.current > 0 && <p className="shrink-0 whitespace-nowrap text-[11px] text-ink-3">{tc("streakDays", { n: streak.current })}</p>}
        </div>
        <div className="mt-4 grid grid-cols-3 divide-x divide-line text-center">
          <Num n={stats.mastered} label={t("numMastered")} />
          <Num n={stats.themesDone} label={t("numThemes")} />
          <Num n={stats.canDo} label={t("numCanDo")} />
        </div>
      </Card>

      <SectionTitle>{t("due")}</SectionTitle>
      <Card className="flex items-center gap-3" onClick={() => router.push("/review")}>
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sound-soft text-sound-ink"><RotateCcw size={20} /></span>
        <div className="flex-1">
          <p className="font-semibold">{stats.due === 0 ? t("dueNone") : t("dueN", { n: stats.due })}</p>
          <p className="text-xs text-ink-3">{stats.due === 0 ? t("dueNoneSub") : t("dueSub", { n: stats.sessionCards, m: stats.dueMinutes })}</p>
        </div>
        <ArrowRight size={18} className="text-ink-3" />
      </Card>
      <p className="mt-6 text-center text-[11px] text-ink-3">{tc("dailyLimit", { n: st.dailyLimit })}</p>
    </div>
  );
}

function Cond({ label, ok, v }: { label: string; ok: boolean; v: number }) {
  return (
    <div>
      <div className="mb-1 flex justify-between">
        <span className="text-ink-2">{label}</span>
        <span className={ok ? "text-ok" : "text-ink-3"}>{ok ? <Check size={14} /> : <Minus size={14} />}</span>
      </div>
      <Progress value={v} tone="grammar" />
    </div>
  );
}

function Num({ n, label }: { n: number; label: string }) {
  return (
    <div className="px-1">
      <p className="text-xl font-bold">{n}</p>
      <p className="text-[11px] text-ink-3">{label}</p>
    </div>
  );
}
