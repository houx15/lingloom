"use client";
import { useTranslations } from "next-intl";
import { Check, Loader2 } from "lucide-react";
import clsx from "clsx";
import { Mascot } from "./Mascot";
import type { LangCode, SessionText } from "@/lib/types";
import type { GenerateProgress } from "@/lib/generate";
import { sentenceText } from "./Reader";
import { LANG_FONT, LANG_VAR } from "@/lib/langStyle";

type ProgressRow = GenerateProgress & { key: string };

function progressRows(events: GenerateProgress[]): ProgressRow[] {
  const rows: ProgressRow[] = [];
  events.forEach((event, index) => {
    if (event.state === "start") {
      rows.push({ ...event, key: `${event.step}-${event.round ?? 0}-${index}` });
      return;
    }
    const row = [...rows].reverse().find((item) =>
      item.step === event.step && item.round === event.round && item.state === "start"
    );
    if (row) row.state = "done";
  });
  return rows;
}

export function PipelineLoader({
  text,
  lang,
  events,
  status,
  failureKind,
  ready,
  onReady,
  onRetry,
  onReadSample,
  onRestart,
}: {
  text?: SessionText;
  lang: LangCode;
  events: GenerateProgress[];
  status?: "ok" | "fallback" | "rejected" | "failed" | "unavailable";
  failureKind?: "failed" | "error" | "rate_limited";
  ready: boolean;
  onReady: () => void;
  onRetry: () => void;
  onReadSample: () => void;
  onRestart: () => void;
}) {
  const t = useTranslations("pipeline");
  const rows = progressRows(events);
  const rejected = status === "rejected";
  const failureMessage = failureKind === "failed"
    ? "fail_failed"
    : failureKind === "error"
    ? "fail_error"
    : failureKind === "rate_limited"
    ? "fail_rateLimited"
    : null;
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
        {rows.map((row) => (
          <li key={row.key} className={clsx("flex items-center gap-3 text-sm", row.state === "done" ? "text-ink" : "text-ink-2")} data-event={row.step} data-state={row.state === "done" ? "done" : "active"}>
            <span className={clsx("flex h-6 w-6 items-center justify-center rounded-full", row.state === "done" ? "bg-ok text-surface" : "bg-surface-2")}>
              {row.state === "done" ? <Check size={14} /> : <Loader2 size={14} className="animate-spin" />}
            </span>
            {row.step === "repair" ? t("repair", { n: row.round ?? 1 }) : t(row.step)}
          </li>
        ))}
      </ol>
      {rejected && (
        <div className="mt-4 rounded-xl bg-bad-soft p-3 text-sm text-bad">
          <p>{t("rejected")}</p>
          <button onClick={onRestart} className="mt-2 min-h-11 rounded-xl bg-surface px-3 font-semibold">{t("anotherTopic")}</button>
        </div>
      )}
      {failureKind && failureMessage && (
        <div className="mt-4 rounded-xl bg-bad-soft p-3 text-sm text-bad">
          <p>{t(failureMessage)}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {failureKind !== "rate_limited" && (
              <button onClick={onRetry} className="min-h-11 rounded-xl bg-surface px-3 font-semibold">{t("retry")}</button>
            )}
            <button onClick={onReadSample} className="min-h-11 rounded-xl bg-surface px-3 font-semibold">{t("readSample")}</button>
            <button onClick={onRestart} className="min-h-11 rounded-xl bg-surface px-3 font-semibold">{t("anotherTopic")}</button>
          </div>
        </div>
      )}
      <div className="mt-6 space-y-2">
        {text?.sentences.map((s, i) => (
          <p key={i} className={clsx("animate-rise rounded-2xl bg-surface p-3 text-lg", LANG_FONT[lang])}>
            {sentenceText(s, lang)}
          </p>
        ))}
      </div>
      <div className="flex-1" />
      <button
        disabled={!ready || rejected || Boolean(failureKind)}
        onClick={onReady}
        className="mb-6 mt-6 min-h-13 rounded-2xl bg-vocab-ink text-[15px] font-semibold text-surface shadow-card disabled:opacity-40"
      >
        {ready ? t("read") : t("pending")}
      </button>
    </div>
  );
}
