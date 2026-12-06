"use client";
import { useState } from "react";
import clsx from "clsx";
import { useTranslations } from "next-intl";
import { Check, X } from "lucide-react";
import type { Exercise as Ex, LangCode } from "@/lib/types";
import { judgeTyped, type Verdict } from "@/lib/core/answer";
import { useL } from "@/lib/l10n";
import { LANG_FONT } from "@/lib/langStyle";
import { AidedInput } from "./AidedInput";
import { Button } from "./ui";
import { useApp } from "@/lib/store";

export function Feedback({ verdict, answer }: { verdict: Verdict; answer: string }) {
  const t = useTranslations("exercise");
  return (
    <div
      role="status"
      className={clsx(
        "mt-3 flex animate-pop items-start gap-2 rounded-2xl p-3 text-sm",
        verdict === "correct" && "bg-ok-soft text-ok",
        verdict === "near" && "bg-near-soft text-near",
        verdict === "wrong" && "bg-bad-soft text-bad",
      )}
    >
      {verdict === "wrong" ? <X size={18} /> : <Check size={18} />}
      <div>
        <p className="font-semibold">{t(verdict)}</p>
        {verdict !== "correct" && <p className="mt-0.5">{t("answerIs", { a: answer })}</p>}
      </div>
    </div>
  );
}

export function Exercise({ ex, lang, onDone, onAsk }: { ex: Ex; lang: LangCode; onDone: (correct: boolean) => void; onAsk?: (question: string) => void }) {
  const t = useTranslations("exercise");
  const ta = useTranslations("askai");
  const uiLang = useApp((s) => s.uiLang);
  const L = useL();
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [order, setOrder] = useState<number[]>([]);
  const [typed, setTyped] = useState("");
  const font = LANG_FONT[lang];

  const answerText = ex.kind === "order" ? ex.answer.join(ex.joiner) : ex.answer;

  const check = () => {
    let v: Verdict = "wrong";
    if (ex.kind === "cloze") v = picked === ex.answer ? "correct" : "wrong";
    if (ex.kind === "order") v = order.map((i) => ex.parts[i]).join(ex.joiner) === ex.answer.join(ex.joiner) ? "correct" : "wrong";
    if (ex.kind === "transform") {
      const final = lang === "ja" ? typed.replace(/n$/i, "ん") : typed;
      const vs = [ex.answer, ...(ex.accept ?? [])].map((a) => judgeTyped(final, a));
      v = vs.includes("correct") ? "correct" : vs.includes("near") ? "near" : "wrong";
    }
    setVerdict(v);
  };

  return (
    <div>
      <p className="text-xs font-medium text-grammar-ink">{t(`kind_${ex.kind}`)}</p>
      {ex.kind === "cloze" && (
        <>
          <p className={clsx("mt-2 text-2xl", font)}>{ex.prompt.replace(/＿|___/, picked ? `【${picked}】` : "＿＿")}</p>
          <div className="mt-4 grid grid-cols-3 gap-2">
            {ex.options.map((o) => (
              <button
                key={o}
                disabled={!!verdict}
                onClick={() => setPicked(o)}
                className={clsx("min-h-13 rounded-2xl border-2 bg-surface text-lg transition", font, picked === o ? "border-ink" : "border-transparent shadow-card")}
              >
                {o}
              </button>
            ))}
          </div>
        </>
      )}
      {ex.kind === "order" && (
        <>
          <div className={clsx("mt-2 flex min-h-14 flex-wrap items-center gap-2 rounded-2xl border-2 border-dashed border-line p-2 text-lg", font)}>
            {order.map((i, k) => (
              <button key={k} disabled={!!verdict} onClick={() => setOrder((o) => o.filter((_, j) => j !== k))} className="min-h-10 rounded-xl bg-grammar-soft px-3">
                {ex.parts[i]}
              </button>
            ))}
          </div>
          <div className={clsx("mt-3 flex flex-wrap gap-2 text-lg", font)}>
            {ex.parts.map((p, i) => (
              <button key={i} disabled={order.includes(i) || !!verdict} onClick={() => setOrder((o) => [...o, i])} className="min-h-11 rounded-xl bg-surface px-3 shadow-card disabled:opacity-30">
                {p}
              </button>
            ))}
          </div>
        </>
      )}
      {ex.kind === "transform" && (
        <>
          <p className="mt-1 text-sm text-ink-2">{L(ex.instruction)}</p>
          <p className={clsx("mt-2 text-2xl", font)}>{ex.from}</p>
          <div className="mt-3">
            <AidedInput lang={lang} value={typed} onChange={setTyped} onEnter={check} />
          </div>
        </>
      )}
      {verdict && <Feedback verdict={verdict} answer={answerText} />}
      {verdict && verdict !== "correct" && onAsk && (
        <button
          onClick={() => onAsk(ex.kind === "cloze" && picked
            ? (uiLang === "zh" ? `为什么是「${answerText}」不是「${picked}」？` : `Why is it “${answerText}” instead of “${picked}”?`)
            : (uiLang === "zh" ? `为什么这里是「${answerText}」？` : `Why is the answer “${answerText}” here?`))}
          className="mt-2 min-h-11 rounded-xl px-2 text-sm font-semibold text-grammar-ink"
        >
          {ta("why")}
        </button>
      )}
      <Button
        block
        tone="grammar"
        className="mt-4"
        disabled={!verdict && ((ex.kind === "cloze" && !picked) || (ex.kind === "order" && order.length < ex.parts.length) || (ex.kind === "transform" && !typed.trim()))}
        onClick={() => (verdict ? onDone(verdict !== "wrong") : check())}
      >
        {verdict ? t("continue") : t("check")}
      </Button>
    </div>
  );
}
