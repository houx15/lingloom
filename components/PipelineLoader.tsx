"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Loader2 } from "lucide-react";
import clsx from "clsx";
import { Mascot } from "./Mascot";
import type { LangCode, SampleText } from "@/lib/types";
import { sentenceText } from "./Reader";
import { LANG_FONT, LANG_VAR } from "@/lib/langStyle";

export const PIPELINE = ["select", "write", "check", "annotate", "audio"] as const;

/**
 * §11.4 — shows pipeline events in order. In the prototype the events are simulated on a timer;
 * in production each step is driven by a real server-sent event.
 */
export function PipelineLoader({ text, lang, onReady }: { text: SampleText; lang: LangCode; onReady: () => void }) {
  const t = useTranslations("pipeline");
  const [done, setDone] = useState(0);
  const [lines, setLines] = useState(0);
  useEffect(() => {
    const timers: number[] = [];
    const at = [500, 1400, 2300, 2900, 3600];
    at.forEach((ms, i) => timers.push(window.setTimeout(() => setDone(i + 1), ms)));
    text.sentences.forEach((_, i) => timers.push(window.setTimeout(() => setLines(i + 1), 900 + i * 300)));
    return () => timers.forEach(clearTimeout);
  }, [text]);
  return (
    <div className="flex flex-1 flex-col px-5 pt-4">
      <div className="flex items-center gap-3">
        <Mascot mood="writing" size={72} accent={LANG_VAR[lang]} />
        <div>
          <p className="font-semibold">{t("title")}</p>
          <p className="text-xs text-ink-3">{t("sub")}</p>
        </div>
      </div>
      <ol className="mt-5 space-y-2">
        {PIPELINE.map((k, i) => (
          <li key={k} className={clsx("flex items-center gap-3 text-sm", i < done ? "text-ink" : i === done ? "text-ink-2" : "text-ink-3")} data-event={k} data-state={i < done ? "done" : i === done ? "active" : "pending"}>
            <span className={clsx("flex h-6 w-6 items-center justify-center rounded-full", i < done ? "bg-ok text-surface" : "bg-surface-2")}>
              {i < done ? <Check size={14} /> : i === done ? <Loader2 size={14} className="animate-spin" /> : null}
            </span>
            {t(k)}
          </li>
        ))}
      </ol>
      <div className="mt-6 space-y-2">
        {text.sentences.slice(0, lines).map((s, i) => (
          <p key={i} className={clsx("animate-rise rounded-2xl bg-surface p-3 text-lg", LANG_FONT[lang])}>
            {sentenceText(s, lang)}
          </p>
        ))}
        {lines < text.sentences.length && <div className="h-12 animate-pulse rounded-2xl bg-surface-2" />}
      </div>
      <div className="flex-1" />
      <button
        disabled={lines < 1}
        onClick={onReady}
        className="mb-6 mt-6 min-h-13 rounded-2xl bg-vocab-ink text-[15px] font-semibold text-surface shadow-card disabled:opacity-40"
      >
        {done >= 3 ? t("read") : t("readEarly")}
      </button>
    </div>
  );
}
