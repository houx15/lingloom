"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowRight, Dices, Lock, MessageCircle, Mic, PenLine, Shuffle, Sparkles, Type } from "lucide-react";
import { Button, Card, Chip, SectionTitle } from "@/components/ui";
import { TopBar } from "@/components/TopBar";
import { Tip } from "@/components/Tip";
import { useApp } from "@/lib/store";
import { buildSeriesSummary } from "@/lib/generate";
import { useActive } from "@/lib/hooks";
import { checkTopic } from "@/lib/safety";
import { useL } from "@/lib/l10n";
import { TEXTS } from "@/lib/content";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/SyncProvider";

const GENRES = ["any", "story", "dialog", "diary", "intro"] as const;
const RANDOM = { zh: ["咖啡", "我的猫", "周末去公园", "做饭", "下雨天", "电子游戏"], en: ["coffee", "my cat", "a weekend in the park", "cooking", "rainy days", "video games"] };
const UNLOCK = { ja: 9, es: 8, fr: 8 };

export default function Learn() {
  const t = useTranslations("learn");
  const tc = useTranslations("common");
  const L = useL();
  const router = useRouter();
  const app = useApp();
  const { code, theme, langName, st } = useActive();
  const [topic, setTopic] = useState("");
  const [genre, setGenre] = useState<(typeof GENRES)[number]>("any");
  const [blocked, setBlocked] = useState(false);
  const series = app.library.filter((e) => e.lang === code).slice(0, 2);
  // Signed out (or without a backend) the pipeline can only hand out the built-in sample texts.
  const { email } = useAuth();
  const samplesLeft = TEXTS[code].filter((text) => !app.library.some((e) => e.lang === code && e.textId === text.id)).length;
  const sampleNotice = !supabase ? "localNote" : !email && samplesLeft === 0 ? "sampleDone" : !email ? "guestNote" : null;

  const go = (raw: string, seriesEntry?: (typeof app.library)[number]) => {
    const tp = raw.trim();
    if (!tp) return;
    const chk = checkTopic(tp);
    if (!chk.ok) {
      setBlocked(true);
      return;
    }
    app.addTopic(tp);
    app.setSession(null);
    app.setSession({
      lang: code,
      textId: "",
      topic: tp,
      themeNo: st.theme,
      genre,
      step: "generating",
      startedAt: Date.now(),
      exerciseIdx: 0,
      correct: 0,
      ...(seriesEntry ? { seriesSummary: buildSeriesSummary(seriesEntry) } : {}),
    });
    router.push("/session");
  };

  const unlocked = st.theme > UNLOCK[code];

  return (
    <div>
      <TopBar where={t("where", { lang: langName, n: theme.no })} />
      <div className="px-5">
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="mt-1 text-sm text-ink-2">{t("sub", { theme: L(theme.title) })}</p>
        <div className="mt-4">
          <Tip id="learn-topic">{t("tip")}</Tip>
          <div className="rounded-card bg-surface p-3 shadow-card">
            <textarea
              value={topic}
              onChange={(e) => { setTopic(e.target.value.slice(0, 50)); setBlocked(false); }}
              placeholder={t("placeholder")}
              rows={2}
              className="w-full resize-none bg-transparent p-1 text-lg outline-none placeholder:text-ink-3"
            />
            <div className="flex items-center justify-between text-xs text-ink-3">
              <span>{topic.length}/50</span>
            </div>
          </div>
          {blocked && <p role="alert" className="mt-2 rounded-xl bg-bad-soft p-2 text-sm text-bad">{t("blocked")}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {GENRES.map((g) => (
              <Chip key={g} active={genre === g} onClick={() => setGenre(g)}>{t(`genre_${g}`)}</Chip>
            ))}
          </div>
          <Button block tone="vocab" className="mt-4" disabled={!topic.trim()} onClick={() => go(topic)}>
            <Sparkles size={18} /> {t("generate")}
          </Button>
          <button onClick={() => go(RANDOM[app.uiLang][Math.floor(Math.random() * 6)])} className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 text-sm text-ink-2">
            <Dices size={16} /> {t("random")}
          </button>
          {sampleNotice && (
            <div role="note" className="mt-2 rounded-2xl bg-surface p-3 text-sm text-ink-2">
              <p>{t(sampleNotice, { n: TEXTS[code].length })}</p>
              {sampleNotice !== "localNote" && (
                <Link href="/login" className="mt-2 flex min-h-11 items-center justify-center rounded-xl bg-ink px-4 font-semibold text-surface">{t("loginToGenerate")}</Link>
              )}
            </div>
          )}
        </div>

        {series.length > 0 && (
          <>
            <SectionTitle>{t("series")}</SectionTitle>
            <div className="space-y-2">
              {series.map((s) => (
                <Card key={s.id} className="flex items-center gap-3" onClick={() => go(s.topic, s)}>
                  <Shuffle size={18} className="text-vocab-ink" />
                  <div className="flex-1">
                    <p className="font-medium">{s.topic}</p>
                    <p className="text-xs text-ink-3">{t("seriesNext", { n: (s.series ?? 1) + 1 })}</p>
                  </div>
                  <ArrowRight size={16} className="text-ink-3" />
                </Card>
              ))}
            </div>
          </>
        )}

        {app.recentTopics.length > 0 && (
          <>
            <SectionTitle>{t("recent")}</SectionTitle>
            <div className="flex flex-wrap gap-2">
              {app.recentTopics.map((r) => (
                <Chip key={r} onClick={() => setTopic(r)}>{r}</Chip>
              ))}
            </div>
          </>
        )}

        <SectionTitle>{t("other")}</SectionTitle>
        <div className="grid grid-cols-2 gap-2">
          <Link href="/practice"><Card tone="output" className="h-full"><PenLine size={18} className="text-output-ink" /><p className="mt-2 font-semibold">{t("output")}</p><p className="text-xs text-ink-2">{t("outputSub")}</p></Card></Link>
          <Link href="/practice?tab=sound"><Card tone="sound" className="h-full"><Mic size={18} className="text-sound-ink" /><p className="mt-2 font-semibold">{t("sound")}</p><p className="text-xs text-ink-2">{app.silent ? t("soundSilent") : t("soundSub")}</p></Card></Link>
          <Link href={unlocked ? "/conversation" : "#"} aria-disabled={!unlocked}>
            <Card className="h-full">
              {unlocked ? <MessageCircle size={18} /> : <Lock size={18} className="text-ink-3" />}
              <p className="mt-2 font-semibold">{t("chat")}</p>
              <p className="text-xs text-ink-2">{unlocked ? t("chatSub") : t("chatLocked", { n: UNLOCK[code] })}</p>
            </Card>
          </Link>
          <Link href="/intro"><Card className="h-full"><Type size={18} /><p className="mt-2 font-semibold">{t("intro")}</p><p className="text-xs text-ink-2">{t("introSub")}</p></Card></Link>
        </div>
        <Link href="/conversation" className="mt-2 block text-center text-xs text-ink-3 underline">{t("chatPreview")}</Link>
        <p className="mt-4 text-center text-[11px] text-ink-3">{tc("protoNote")}</p>
      </div>
    </div>
  );
}
