"use client";
import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import clsx from "clsx";
import { Award, Check, Flag, Lock, MessageCircle } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { Card, Chip, Segmented, SectionTitle, Sheet } from "@/components/ui";
import { Heatmap, HeatLegend, dayTotal } from "@/components/Heatmap";
import { Mascot } from "@/components/Mascot";
import { todayKey, useApp } from "@/lib/store";
import { useActive, useActivity, useStats } from "@/lib/hooks";
import { CAN_DO, THEMES } from "@/lib/content/themes";
import { computeStreaks } from "@/lib/core/streak";
import { activityFromDone, weeklyMinutes, type DayActivity } from "@/lib/core/stats";
import { LANG_META } from "@/lib/content";
import { LANG_VAR } from "@/lib/langStyle";
import { useL } from "@/lib/l10n";
import type { LangCode, Theme } from "@/lib/types";

export default function Journey() {
  const t = useTranslations("journey");
  const [tab, setTab] = useState<"map" | "grid" | "data">("map");
  const { langName } = useActive();
  return (
    <div>
      <TopBar where={`${langName} · ${t("where")}`} />
      <div className="px-5">
        <Segmented value={tab} onChange={setTab} options={[{ value: "map", label: t("tabMap") }, { value: "grid", label: t("tabGrid") }, { value: "data", label: t("tabData") }]} />
        <div className="mt-4">{tab === "map" ? <RouteMap /> : tab === "grid" ? <Grid /> : <Data />}</div>
      </div>
    </div>
  );
}

const MILESTONES: { at: number; key: string }[] = [
  { at: 1, key: "m_firstText" },
  { at: 4, key: "m_100" },
  { at: 9, key: "m_firstChat" },
  { at: 12, key: "m_300" },
  { at: 17, key: "m_500" },
];

function RouteMap() {
  const t = useTranslations("journey");
  const L = useL();
  const { code, st } = useActive();
  const app = useApp();
  const themes = THEMES[code];
  const stage1 = themes.filter((x) => x.stage === 1).length;
  const [sel, setSel] = useState<Theme | null>(null);
  const cando = CAN_DO[code];
  const accent = LANG_VAR[code];
  const ROW = 76;
  const xs = [0.2, 0.5, 0.8, 0.5];
  const pos = (i: number) => ({ x: xs[i % 4] * 100, y: 70 + i * ROW });
  const height = 70 + (themes.length + 1) * ROW + 40;
  const path = useMemo(() => {
    let d = `M 50 20`;
    for (let i = 0; i < themes.length; i++) {
      const p = pos(i);
      d += ` L ${p.x} ${p.y}`;
    }
    return d;
  }, [themes.length]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <p className="mb-2 text-sm text-ink-2">{t("mapSub", { lang: LANG_META[code].name[app.uiLang] })}</p>
      <div className="relative rounded-card bg-surface shadow-card" style={{ height }}>
        <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
          <path d={path} fill="none" stroke="var(--color-line)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeDasharray="6 6" />
        </svg>
        <div className="absolute left-1/2 top-2 -translate-x-1/2 rounded-chip bg-vocab-soft px-3 py-1 text-xs font-semibold text-vocab-ink">{t("start")}</div>
        {themes.map((th, i) => {
          const p = pos(i);
          const done = th.no < st.theme;
          const cur = th.no === st.theme;
          const locked = th.no > st.theme;
          const cd = cando.find((c) => c.theme === th.no);
          const ms = MILESTONES.find((m) => m.at === th.no);
          const left = p.x > 50;
          return (
            <div key={th.no}>
              {th.no === stage1 + 1 && (
                <div className="absolute left-3 right-3 flex items-center gap-2 text-[11px] font-semibold text-ink-3" style={{ top: p.y - ROW / 2 - 8 }}>
                  <span className="h-px flex-1 bg-ink-3" />
                  <Flag size={12} /> {t("gate")}
                  <span className="h-px flex-1 bg-ink-3" />
                </div>
              )}
              <button
                onClick={() => setSel(th)}
                aria-label={`${th.no} ${L(th.title)}`}
                className={clsx("absolute flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-4 text-sm font-bold transition", locked ? "border-surface-2 bg-surface-2 text-ink-3" : "border-surface text-surface shadow-card", cur && "ring-4 ring-output")}
                style={{ left: `${p.x}%`, top: p.y, background: locked ? undefined : done ? accent : "var(--color-ink)" }}
              >
                {done ? <Check size={18} /> : locked ? <Lock size={14} /> : th.no}
              </button>
              {cur && <div className="absolute -translate-y-1/2" style={{ left: `calc(${p.x}% + ${left ? 30 : -78}px)`, top: p.y - 6 }}><Mascot mood="happy" size={44} accent={accent} /></div>}
              <div className={clsx("absolute w-[38%] -translate-y-1/2 text-[12px] leading-tight", left ? "text-right" : "text-left", locked && "opacity-50")} style={left ? { right: `${100 - p.x + 9}%`, top: p.y } : { left: `${p.x + 9}%`, top: p.y }}>
                {!cur && <p className="font-semibold">{L(th.title)}</p>}
                {cur && <p className="font-semibold">{t("here")} · {L(th.title)}</p>}
                {cd && <p className="mt-0.5 inline-flex items-center gap-1 text-output-ink"><MessageCircle size={11} />{L(cd.title)}</p>}
                {ms && <p className="mt-0.5 inline-flex items-center gap-1 text-grammar-ink"><Award size={11} />{t(ms.key)}</p>}
              </div>
            </div>
          );
        })}
      </div>
      <Sheet open={!!sel} onClose={() => setSel(null)} title={sel ? `${t("theme", { n: sel.no })} · ${L(sel.title)}` : ""}>
        {sel && (
          <div className="space-y-3">
            <p className={clsx("rounded-xl bg-grammar-soft p-3 text-sm text-grammar-ink", code === "ja" && "font-jp")}>{sel.points}</p>
            <p className="text-sm"><span className="text-ink-3">{t("goal")}：</span>{L(sel.goal)}</p>
            <p className="text-sm text-ink-3">{sel.level} · {t(`stage${sel.stage}`)}</p>
            <p className="text-sm font-semibold">{t("textsHere")}</p>
            {app.library.filter((e) => e.lang === code && e.theme === sel.no).length === 0 ? (
              <p className="text-sm text-ink-3">{sel.no <= st.theme ? t("noTextsYet") : t("locked")}</p>
            ) : (
              app.library.filter((e) => e.lang === code && e.theme === sel.no).map((e) => <p key={e.id} className="text-sm">· {e.topic} <span className="text-ink-3">{e.date}</span></p>)
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
}

function Grid() {
  const t = useTranslations("journey");
  const app = useApp();
  const data = useActivity();
  const [lang, setLang] = useState<LangCode | "all">("all");
  const [day, setDay] = useState<DayActivity | null>(data[data.length - 1]);
  const streak = computeStreaks(data.map((d) => dayTotal(d, lang) > 0), (new Date(data[0].date).getDay()));
  return (
    <div>
      <div className="mb-3 flex gap-2 overflow-x-auto">
        <Chip active={lang === "all"} onClick={() => setLang("all")}>{t("all")}</Chip>
        {app.langs.map((l) => (
          <Chip key={l.code} active={lang === l.code} onClick={() => setLang(l.code)}>{LANG_META[l.code].name[app.uiLang]}</Chip>
        ))}
      </div>
      <Card>
        <p className="mb-2 text-sm font-semibold">{t("gridTitle")}</p>
        <Heatmap data={data} lang={lang} onPick={setDay} />
        <HeatLegend />
        <p className="mt-1 text-[11px] text-ink-3">{t("gridHow")}</p>
      </Card>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Card><p className="text-2xl font-bold">{streak.current}</p><p className="text-xs text-ink-3">{t("streak")}</p></Card>
        <Card><p className="text-2xl font-bold">{streak.longest}</p><p className="text-xs text-ink-3">{t("longest")}</p></Card>
      </div>
      <p className="mt-2 rounded-xl bg-vocab-soft p-3 text-xs text-vocab-ink">{t("restDays")}</p>
      {day && (
        <Card className="mt-3">
          <p className="text-sm font-semibold">{day.date}</p>
          {dayTotal(day, "all") === 0 ? (
            <p className="mt-1 text-sm text-ink-3">{t("dayNone")}</p>
          ) : (
            <div className="mt-2 grid grid-cols-2 gap-y-1 text-sm">
              {(["ja", "es", "fr"] as const).filter((l) => day.minutes[l] > 0).map((l) => (
                <p key={l}>{LANG_META[l].name[app.uiLang]} · {t("min", { n: day.minutes[l] })}</p>
              ))}
              <p className="text-ink-2">{t("sessions", { n: day.sessions })}</p>
              <p className="text-ink-2">{t("newW", { n: day.newWords })}</p>
              <p className="text-ink-2">{t("reviews", { n: day.reviews })}</p>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function Data() {
  const t = useTranslations("journey");
  const L = useL();
  const { code } = useActive();
  const stats = useStats(code);
  const doneByDate = useApp((s) => s.doneByDate);
  const today = todayKey();
  const todayDate = useMemo(() => new Date(`${today}T00:00:00.000Z`), [today]);
  const weekly = useMemo(
    () => weeklyMinutes(doneByDate, code, 12, todayDate),
    [code, doneByDate, todayDate],
  );
  const activity = useMemo(() => {
    const firstDate = Object.keys(doneByDate).filter((date) => date <= today).sort()[0];
    const days = firstDate
      ? Math.floor((todayDate.getTime() - Date.parse(`${firstDate}T00:00:00.000Z`)) / 86_400_000) + 1
      : 1;
    return activityFromDone(doneByDate, days, todayDate);
  }, [doneByDate, today, todayDate]);
  const streakDays = activity.map((day) => {
    const done = doneByDate[day.date];
    const session = (["A", "B", "C"] as const).some((kind) => done?.[kind]?.includes(code));
    return day.minutes[code] > 0 || session ||
      (done?.reviewsByLang?.[code] ?? 0) > 0 ||
      (done?.newWordsByLang?.[code] ?? 0) > 0;
  });
  const firstDate = activity[0]?.date ?? today;
  const streak = computeStreaks(
    streakDays,
    new Date(`${firstDate}T00:00:00.000Z`).getUTCDay(),
  );
  const hasActivity = streakDays.some(Boolean) ||
    stats.mastered > 0 ||
    stats.learning > 0 ||
    stats.reviews30 > 0 ||
    stats.minutesTotal > 0 ||
    stats.textsRead > 0;
  const max = Math.max(1, ...weekly);
  const W = 300;
  const H = 150;
  const pts = weekly.map((v, i) => [30 + (i * (W - 40)) / (weekly.length - 1), H - 20 - (v / max) * (H - 40)]);
  const accuracy = stats.accuracy30 === null ? "—" : `${Math.round(stats.accuracy30 * 100)}%`;
  return (
    <div>
      <div className="grid grid-cols-2 gap-2">
        <Metric value={stats.mastered} label={t("masteredWords")} />
        <Metric value={stats.learning} label={t("learningWords")} />
        <Metric value={stats.reviews30} label={t("reviews30")} detail={`${t("accuracy")} · ${accuracy}`} />
        <Metric value={stats.minutesWeek} label={t("minutesWeek")} />
        <Metric value={stats.minutesTotal} label={t("minutesTotal")} />
        <Metric value={stats.textsRead} label={t("textsRead")} />
        <Metric value={streak.current} label={t("streak")} />
        <Metric value={streak.longest} label={t("longest")} />
      </div>

      {hasActivity ? (
        <Card className="mt-3">
          <p className="text-sm font-semibold">{t("chartTitle")}</p>
          <p className="text-[11px] text-ink-3">{t("chartHow")}</p>
          <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full" role="img" aria-label={t("chartTitle")}>
            <line x1="30" y1={H - 20} x2={W - 10} y2={H - 20} stroke="var(--color-line)" />
            <line x1="30" y1="10" x2="30" y2={H - 20} stroke="var(--color-line)" />
            <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke={LANG_VAR[code]} strokeWidth="2.5" strokeLinejoin="round" />
            {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="2.5" fill={LANG_VAR[code]} />)}
            <text x="30" y={H - 6} fontSize="9" fill="var(--color-ink-3)">{t("week1")}</text>
            <text x={W - 10} y={H - 6} fontSize="9" textAnchor="end" fill="var(--color-ink-3)">{t("weekN", { n: weekly.length })}</text>
            <text x="26" y="14" fontSize="9" textAnchor="end" fill="var(--color-ink-3)">{max}</text>
            <text x="26" y={H - 20} fontSize="9" textAnchor="end" fill="var(--color-ink-3)">0</text>
          </svg>
          <p className="text-center text-[10px] text-ink-3">{t("xAxis")} · {t("yAxis")}</p>
        </Card>
      ) : (
        <p className="mt-3 text-center text-sm text-ink-3">{t("activityEmpty")}</p>
      )}

      <SectionTitle>{t("canDo")}</SectionTitle>
      <div className="space-y-2">
        {CAN_DO[code].map((c, i) => {
          const done = i < stats.canDo;
          return (
            <Card key={i} className="flex items-center gap-3">
              <span className={clsx("flex h-8 w-8 items-center justify-center rounded-full", done ? "bg-ok text-surface" : "bg-surface-2 text-ink-3")}>{done ? <Check size={16} /> : <MessageCircle size={14} />}</span>
              <div className="flex-1">
                <p className="text-sm font-medium">{L(c.title)}</p>
                <p className="text-[11px] text-ink-3">{t("unlockAt", { n: c.theme })}</p>
              </div>
            </Card>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-ink-3">{t("canDoNote")}</p>
    </div>
  );
}

function Metric({ value, label, detail }: { value: number | string; label: string; detail?: string }) {
  return (
    <Card className="min-w-0">
      <p className="text-xl font-bold">{value}</p>
      <p className="mt-1 break-words text-[11px] leading-snug text-ink-3">{label}</p>
      {detail && <p className="mt-1 break-words text-[11px] leading-snug text-ink-2">{detail}</p>}
    </Card>
  );
}
