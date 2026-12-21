"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import clsx from "clsx";
import { Calendar, Check, Coffee, Compass, Eye, Lightbulb, MessageCircle, Palette, Send, Sun, UserRound, Volume2 } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { Button, Card, Pill } from "@/components/ui";
import { AidedInput } from "@/components/AidedInput";
import { Mascot } from "@/components/Mascot";
import { useApp } from "@/lib/store";
import { useActive } from "@/lib/hooks";
import { SCENARIOS, SCRIPTS } from "@/lib/content/scenarios";
import { TEXTS, WORDS } from "@/lib/content";
import { mockCorrect, type CorrectionError } from "@/lib/correct";
import { buildAllowedGrammarPoints, converseTurn, localizeExplanation, type ConversationTurn } from "@/lib/ai";
import { useL } from "@/lib/l10n";
import { speak } from "@/lib/speech";
import { LANG_FONT, LANG_VAR } from "@/lib/langStyle";

const SCENARIO_ICON: Record<string, typeof UserRound> = {
  intro: UserRound,
  hobby: Palette,
  order: Coffee,
  way: Compass,
  plan: Calendar,
  weekend: Sun,
};

type Msg = {
  from: "ai" | "me";
  text: string;
  turn?: number;
  translation?: string;
  live?: boolean;
  feedback?: { corrected: string; explanation: string };
};

export default function Conversation() {
  const t = useTranslations("chat");
  const common = useTranslations("common");
  const router = useRouter();
  const L = useL();
  const app = useApp();
  const { code, langName, theme } = useActive();
  const [scenario, setScenario] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [turn, setTurn] = useState(0);
  const [input, setInput] = useState("");
  const [showTr, setShowTr] = useState<Record<number, boolean>>({});
  const [errors, setErrors] = useState<{ said: string; e: CorrectionError; fixed: string }[]>([]);
  const [report, setReport] = useState(false);
  const [typing, setTyping] = useState(false);
  const script = SCRIPTS[code];
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs, typing]);

  const begin = (id: string) => {
    setScenario(id);
    setMsgs([{ from: "ai", text: script[0].ai, translation: L(script[0].tr), turn: 0, live: false }]);
    setTurn(0);
  };
  const send = async () => {
    const v = input.trim();
    if (!v || typing) return;
    const nt = turn + 1;
    const history: ConversationTurn[] = msgs.slice(-12).map((message) => ({
      role: message.from === "me" ? "learner" : "assistant",
      text: message.text,
    }));
    const scenarioItem = SCENARIOS.find((item) => item.id === scenario);
    const recentTopics = app.recentTopics.slice(0, 5);
    let scenarioName: string;
    if (scenarioItem) {
      scenarioName = L(scenarioItem.title);
    } else if (scenario === "free" && recentTopics.length > 0) {
      scenarioName = app.uiLang === "zh"
        ? `聊这些最近感兴趣的话题：${recentTopics.join("、")}`
        : `Talk about these recent interests: ${recentTopics.join(", ")}`;
    } else {
      scenarioName = app.uiLang === "zh"
        ? "聊最近感兴趣的话题"
        : "talk about a recent interest";
    }
    const role = scenario === "order"
      ? app.uiLang === "zh" ? "咖啡店店员" : "a cafe worker"
      : app.uiLang === "zh" ? "友好的对话伙伴" : "a friendly conversation partner";
    const knownWords = Object.values(WORDS[code])
      .filter((word) => {
        const status = app.wordStatus[`${code}:${word.id}`] ?? word.status;
        return status === "learning" || status === "mastered";
      })
      .slice(0, 80)
      .map((word) => word.lemma);
    const context = {
      scenario: scenarioName,
      role,
      allowedPoints: buildAllowedGrammarPoints(code, theme.no),
      knownWords,
    };
    setMsgs((m) => [...m, { from: "me", text: v }]);
    setInput("");
    setTyping(true);
    const live = await converseTurn(code, app.uiLang, context, v, history);
    if (live) {
      if (live.feedback) {
        const error: CorrectionError = {
          span: v,
          type: "grammar",
          grammar_point_id: "other",
          explanation: localizeExplanation(live.feedback.explanation, app.uiLang),
        };
        setErrors((items) => [...items, { said: v, e: error, fixed: live.feedback!.corrected }]);
      }
    } else {
      const result = mockCorrect(code, v, TEXTS[code][0].focus, false);
      if (!result.is_correct) {
        setErrors((items) => [...items, ...result.errors.map((error) => ({ said: v, e: error, fixed: result.corrected }))]);
      }
      await new Promise<void>((resolve) => window.setTimeout(resolve, 900));
    }
    setTyping(false);
    const fallback = script[nt];
    setMsgs((items) => [...items, {
      from: "ai",
      text: live?.reply ?? fallback.ai,
      translation: live?.translation ?? L(fallback.tr),
      feedback: live?.feedback ?? undefined,
      live: !!live,
      turn: nt,
    }]);
    setTurn(nt);
    if (nt >= script.length - 1) window.setTimeout(() => setReport(true), 1200);
  };

  if (!scenario) {
    return (
      <div className="min-h-dvh">
        <TopBar where={`${langName} · ${t("where")}`} back="/learn" />
        <div className="px-5 pb-8">
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="mt-1 text-sm text-ink-2">{t("sub")}</p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            {SCENARIOS.map((s) => (
              <Card key={s.id} onClick={() => begin(s.id)}>
                {(() => { const Icon = SCENARIO_ICON[s.id] ?? MessageCircle; return <Icon size={24} className="text-ink-2" aria-hidden />; })()}
                <p className="mt-2 font-semibold">{L(s.title)}</p>
              </Card>
            ))}
          </div>
          <Card tone="vocab" className="mt-3" onClick={() => begin("free")}>
            <p className="font-semibold">{t("free")}</p>
            <p className="text-xs text-ink-2">{t("freeSub")}</p>
          </Card>
          <p className="mt-4 text-center text-[11px] text-ink-3">{t("protoScript")}</p>
        </div>
      </div>
    );
  }

  if (report) {
    const done = turn >= script.length - 1 && errors.length <= 2;
    const shownWords = msgs.flatMap((message) => {
      if (message.from !== "ai" || message.live || message.turn === undefined) {
        return [];
      }
      const word = script[message.turn]?.newWord;
      return word ? [word] : [];
    });
    return (
      <div className="flex min-h-dvh flex-col">
        <TopBar where={`${langName} · ${t("report")}`} close={() => router.push("/today")} />
        <div className="flex-1 px-5 pb-8">
          <div className="flex flex-col items-center text-center">
            <Mascot mood={done ? "celebrate" : "encourage"} size={96} accent={LANG_VAR[code]} />
            <h1 className="mt-2 text-xl font-bold">{done ? t("taskDone") : t("taskNotYet")}</h1>
            <p className="text-sm text-ink-2">{t("taskCriteria")}</p>
          </div>
          <h2 className="mb-2 mt-6 font-semibold">{t("newWords")}</h2>
          {shownWords.map((word) => (
            <Card key={word.w} className="mb-2 flex items-center justify-between">
              <span>
                <span className={clsx("font-semibold", LANG_FONT[code])}>{word.w}</span>{" "}
                <span className="text-sm text-ink-2">{L(word.gloss)}</span>
              </span>
              <Button variant="soft" className="min-h-9 px-3 text-xs">{t("addReview")}</Button>
            </Card>
          ))}
          <h2 className="mb-2 mt-6 font-semibold">{t("errors", { n: errors.length })}</h2>
          {errors.length === 0 ? <p className="text-sm text-ink-2">{t("noErrors")}</p> : errors.map((x, k) => (
            <Card key={k} className="mb-2 text-sm">
              <p className={clsx("text-bad line-through", LANG_FONT[code])}>{x.said}</p>
              <p className={clsx("text-ok", LANG_FONT[code])}>{x.fixed}</p>
              <p className="mt-1 text-ink-2">{L(x.e.explanation)}</p>
              <p className="mt-1 text-xs text-ink-3">{t("errorCard")}</p>
            </Card>
          ))}
        </div>
        <div className="px-5 pb-6"><Button block onClick={() => { app.markDone("C", app.anchor, code); if (turn >= 1) app.recordChat(code); router.push("/today"); }}>{t("finish")}</Button></div>
      </div>
    );
  }

  const cur = script[turn];
  return (
    <div className="flex h-dvh flex-col">
      <TopBar where={`${langName} · ${L(SCENARIOS.find((s) => s.id === scenario)?.title ?? { zh: "自由对话", en: "Free chat" })}`} close={() => setReport(true)} />
      <div className="flex-1 space-y-3 overflow-y-auto px-5 py-2">
        {msgs.map((m, k) => (
          <div key={k} className={clsx("flex", m.from === "me" ? "justify-end" : "justify-start")}>
            <div className={clsx("max-w-[82%] animate-rise rounded-3xl px-4 py-3", m.from === "me" ? "rounded-br-lg bg-ink text-surface" : "rounded-bl-lg bg-surface shadow-card")}>
              {m.from === "ai" && (
                <span className="mb-1 inline-flex rounded-chip bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-ink-2">
                  {common(m.live ? "aiBadge" : "exampleBadge")}
                </span>
              )}
              <p className={clsx("text-[17px] leading-relaxed", LANG_FONT[code])}>{m.text}</p>
              {m.from === "ai" && m.turn !== undefined && (
                <>
                  {!m.live && script[m.turn].newWord && (
                    <p className="mt-1 text-xs text-vocab-ink">
                      <span className="rounded bg-vocab-soft px-1">{script[m.turn].newWord!.w}</span> {L(script[m.turn].newWord!.gloss)}
                    </p>
                  )}
                  {showTr[k] && <p className="mt-1 text-sm text-ink-2">{m.translation ?? L(script[m.turn].tr)}</p>}
                  {m.feedback && (
                    <div className="mt-2 rounded-xl bg-output-soft p-2 text-xs text-ink">
                      <p className="font-semibold">{t("feedback")}</p>
                      <p className={clsx("mt-1", LANG_FONT[code])}>{m.feedback.corrected}</p>
                      <p className="mt-1 text-ink-2">{m.feedback.explanation}</p>
                    </div>
                  )}
                  <div className="mt-1 flex gap-1 text-ink-3">
                    {!app.silent && <button aria-label={t("listen")} onClick={() => speak(m.text, code)} className="flex h-8 w-8 items-center justify-center rounded-full"><Volume2 size={14} /></button>}
                    <button aria-label={t("translate")} onClick={() => setShowTr((x) => ({ ...x, [k]: !x[k] }))} className="flex h-8 w-8 items-center justify-center rounded-full"><Eye size={14} /></button>
                  </div>
                </>
              )}
            </div>
          </div>
        ))}
        {typing && (
          <div className="flex items-center gap-2">
            <Mascot mood="thinking" size={24} />
            <div className="w-16 animate-pulse rounded-3xl bg-surface px-4 py-3 text-ink-3">···</div>
          </div>
        )}
        <div ref={end} />
      </div>
      {turn < script.length - 1 ? (
        <div className="border-t border-line bg-surface px-4 pb-4 pt-2">
          <div className="flex items-center gap-2">
            <Pill tone="output">{t("turnOf", { i: turn + 1, n: script.length - 1 })}</Pill>
            {!msgs.some((message) => message.from === "ai" && message.live) && (
              <button onClick={() => setInput(cur.hint)} className="ml-auto flex min-h-9 items-center gap-1 rounded-xl px-2 text-xs text-output-ink"><Lightbulb size={14} />{t("hint")}</button>
            )}
          </div>
          <div className="mt-1 flex items-start gap-2">
            <div className="flex-1"><AidedInput lang={code} value={input} onChange={setInput} onEnter={send} placeholder={t("placeholder")} /></div>
            <button aria-label={t("send")} onClick={send} disabled={!input.trim() || typing} className="mt-1 flex h-12 w-12 items-center justify-center rounded-2xl bg-ink text-surface disabled:opacity-30"><Send size={18} /></button>
          </div>
        </div>
      ) : (
        <div className="border-t border-line bg-surface p-4">
          <Button block onClick={() => setReport(true)}><Check size={18} />{t("seeReport")}</Button>
        </div>
      )}
    </div>
  );
}
