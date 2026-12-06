"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import clsx from "clsx";
import { Check, Eye, Lightbulb, Send, Volume2 } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { Button, Card, Pill } from "@/components/ui";
import { AidedInput } from "@/components/AidedInput";
import { Mascot } from "@/components/Mascot";
import { useApp } from "@/lib/store";
import { useActive } from "@/lib/hooks";
import { SCENARIOS, SCRIPTS } from "@/lib/content/scenarios";
import { TEXTS } from "@/lib/content";
import { mockCorrect, type CorrectionError } from "@/lib/correct";
import { useL } from "@/lib/l10n";
import { speak } from "@/lib/speech";
import { LANG_FONT, LANG_VAR } from "@/lib/langStyle";

type Msg = { from: "ai" | "me"; text: string; turn?: number };

export default function Conversation() {
  const t = useTranslations("chat");
  const router = useRouter();
  const L = useL();
  const app = useApp();
  const { code, langName } = useActive();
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
    setMsgs([{ from: "ai", text: script[0].ai, turn: 0 }]);
    setTurn(0);
  };
  const send = () => {
    const v = input.trim();
    if (!v) return;
    const res = mockCorrect(code, v, TEXTS[code][0].focus, false);
    if (!res.is_correct) setErrors((x) => [...x, ...res.errors.map((e) => ({ said: v, e, fixed: res.corrected }))]);
    const nt = turn + 1;
    setMsgs((m) => [...m, { from: "me", text: v }]);
    setInput("");
    setTyping(true);
    window.setTimeout(() => {
      setTyping(false);
      setMsgs((m) => [...m, { from: "ai", text: script[nt].ai, turn: nt }]);
      setTurn(nt);
      if (nt >= script.length - 1) window.setTimeout(() => setReport(true), 1200);
    }, 900);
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
                <p className="text-2xl" aria-hidden>{s.emoji}</p>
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
          {script.filter((s) => s.newWord).map((s) => (
            <Card key={s.newWord!.w} className="mb-2 flex items-center justify-between">
              <span><span className={clsx("font-semibold", LANG_FONT[code])}>{s.newWord!.w}</span> <span className="text-sm text-ink-2">{L(s.newWord!.gloss)}</span></span>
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
        <div className="px-5 pb-6"><Button block onClick={() => { app.markDone("C", app.anchor, code); router.push("/today"); }}>{t("finish")}</Button></div>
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
              <p className={clsx("text-[17px] leading-relaxed", LANG_FONT[code])}>{m.text}</p>
              {m.from === "ai" && m.turn !== undefined && (
                <>
                  {script[m.turn].newWord && (
                    <p className="mt-1 text-xs text-vocab-ink">
                      <span className="rounded bg-vocab-soft px-1">{script[m.turn].newWord!.w}</span> {L(script[m.turn].newWord!.gloss)}
                    </p>
                  )}
                  {showTr[k] && <p className="mt-1 text-sm text-ink-2">{L(script[m.turn].tr)}</p>}
                  <div className="mt-1 flex gap-1 text-ink-3">
                    {!app.silent && <button aria-label={t("listen")} onClick={() => speak(m.text, code)} className="flex h-8 w-8 items-center justify-center rounded-full"><Volume2 size={14} /></button>}
                    <button aria-label={t("translate")} onClick={() => setShowTr((x) => ({ ...x, [k]: !x[k] }))} className="flex h-8 w-8 items-center justify-center rounded-full"><Eye size={14} /></button>
                  </div>
                </>
              )}
            </div>
          </div>
        ))}
        {typing && <div className="w-16 animate-pulse rounded-3xl bg-surface px-4 py-3 text-ink-3">···</div>}
        <div ref={end} />
      </div>
      {turn < script.length - 1 ? (
        <div className="border-t border-line bg-surface px-4 pb-4 pt-2">
          <div className="flex items-center gap-2">
            <Pill tone="output">{t("turnOf", { i: turn + 1, n: script.length - 1 })}</Pill>
            <button onClick={() => setInput(cur.hint)} className="ml-auto flex min-h-9 items-center gap-1 rounded-xl px-2 text-xs text-output-ink"><Lightbulb size={14} />{t("hint")}</button>
          </div>
          <div className="mt-1 flex items-start gap-2">
            <div className="flex-1"><AidedInput lang={code} value={input} onChange={setInput} onEnter={send} placeholder={t("placeholder")} /></div>
            <button aria-label={t("send")} onClick={send} disabled={!input.trim()} className="mt-1 flex h-12 w-12 items-center justify-center rounded-2xl bg-ink text-surface disabled:opacity-30"><Send size={18} /></button>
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
