"use client";
import { Fragment, useState } from "react";
import clsx from "clsx";
import { Eye, EyeOff, Flag } from "lucide-react";
import { useTranslations } from "next-intl";
import type { LangCode, Sentence, Token, Word } from "@/lib/types";
import { useApp } from "@/lib/store";
import { useL } from "@/lib/l10n";
import { LANG_FONT } from "@/lib/langStyle";
import { resolveTokenWord } from "@/lib/generate";
import { SpeechControl, type useSpeechPlayback } from "./SpeechButton";
import { activeTokenIndexes, sentenceText, tokenCharRanges } from "@/components/readerText";

export { activeTokenIndexes, sentenceText, tokenCharRanges };

function Surface({ tok, lang, word }: { tok: Token; lang: LangCode; word?: Word }) {
  const { furigana, showStress, showSilent, wordStatus } = useApp();
  if (lang === "ja" && tok.ruby) {
    const status = word
      ? wordStatus[`ja:${word.sourceWordId ?? word.id}`] ?? word.status
      : "mastered";
    const show = furigana === "all" || (furigana === "new" && status === "new");
    return (
      <>
        {tok.ruby.map(([base, rt], i) =>
          rt && show ? (
            <ruby key={i}>
              {base}
              <rt>{rt}</rt>
            </ruby>
          ) : (
            <Fragment key={i}>{base}</Fragment>
          ),
        )}
      </>
    );
  }
  if (lang === "es" && tok.st && showStress) {
    const [a, b] = tok.st;
    return (
      <>
        {tok.s.slice(0, a)}
        <span className="font-bold text-sound-ink">{tok.s.slice(a, b)}</span>
        {tok.s.slice(b)}
      </>
    );
  }
  if (lang === "fr" && tok.sil && showSilent) {
    return (
      <>
        {[...tok.s].map((ch, i) => (
          <span key={i} className={clsx(tok.sil!.includes(i) && "opacity-35")}>
            {ch}
          </span>
        ))}
      </>
    );
  }
  return <>{tok.s}</>;
}

export function Reader({
  sentences,
  lang,
  onWord,
  onUnknown,
  highlightGrammar,
  words = {},
  playback,
  spoken,
  onPlay,
  textKey,
}: {
  sentences: Sentence[];
  lang: LangCode;
  onWord?: (w: Word) => void;
  onUnknown?: (surface: string) => void;
  highlightGrammar?: boolean;
  words?: Record<string, Word>;
  playback?: ReturnType<typeof useSpeechPlayback>;
  spoken?: Sentence[];
  onPlay?: (i: number) => void;
  textKey: string;
}) {
  const t = useTranslations("reader");
  const L = useL();
  const { showGender, showSilent, wordStatus, flagged, set, silent, customWords } = useApp();
  const [shown, setShown] = useState<Record<number, boolean>>({});
  return (
    <div className="space-y-2">
      {sentences.map((s, si) => {
        const fkey = `${textKey}:${si}`;
        const phase = playback?.index === si ? playback.phase : "idle";
        const activeTokens = phase === "playing" && playback?.range
          ? activeTokenIndexes(spoken?.[si] ?? s, lang, playback.range)
          : [];
        return (
          <div key={si} className={clsx("rounded-2xl p-3 transition", phase === "playing" ? "bg-sound-soft" : "bg-surface")}>
            <p className={clsx("text-[20px] leading-[2.3]", LANG_FONT[lang])}>
              {s.tokens.map((tok, ti) => {
                const w = resolveTokenWord(tok, lang, words, customWords);
                const status = w
                  ? wordStatus[`${lang}:${w.sourceWordId ?? w.id}`] ?? w.status
                  : undefined;
                const space = lang !== "ja" && ti > 0 && !tok.p && !s.tokens[ti - 1].join;
                const prev = ti > 0 ? s.tokens[ti - 1] : undefined;
                const unknown = !w && !tok.p && !!onUnknown;
                const activeToken = activeTokens.includes(ti);
                return (
                  <Fragment key={ti}>
                    {space && (prev?.li && showSilent && lang === "fr" ? <span className="text-sound-ink">‿</span> : " ")}
                    <span
                      onClick={w && onWord ? () => onWord(w) : unknown ? () => onUnknown?.(tok.s) : undefined}
                      className={clsx(
                        "rounded-md",
                        w && onWord && "cursor-pointer",
                        unknown && "cursor-pointer underline decoration-dotted underline-offset-4",
                        status === "new" && !activeToken && "bg-vocab-soft px-0.5",
                        activeToken && "bg-surface text-sound-ink shadow-card",
                        highlightGrammar && tok.g && "bg-grammar-soft px-0.5 font-semibold text-grammar-ink underline decoration-grammar decoration-2 underline-offset-4",
                        showGender && w?.gender && !highlightGrammar && !activeToken && (w.gender === "m" ? "gender-m" : "gender-f"),
                      )}
                    >
                      <Surface tok={tok} lang={lang} word={w} />
                    </span>
                  </Fragment>
                );
              })}
            </p>
            {shown[si] && <p className="mt-1 animate-fade text-sm text-ink-2">{L(s.tr)}</p>}
            <div className="mt-1 flex items-center gap-1 text-ink-3">
              {onPlay && !silent && (
                <SpeechControl phase={phase} label={t("playSentence")} onClick={() => onPlay(si)}
                  size={16} playIcon className="flex h-11 w-11 items-center justify-center rounded-full text-sound-ink" />
              )}
              <button aria-label={t("translation")} onClick={() => setShown((x) => ({ ...x, [si]: !x[si] }))} className="flex h-9 items-center gap-1 rounded-full px-2 text-xs">
                {shown[si] ? <EyeOff size={15} /> : <Eye size={15} />} {t("translation")}
              </button>
              <button
                aria-label={t("flag")}
                onClick={() => set({ flagged: flagged.includes(fkey) ? flagged.filter((x) => x !== fkey) : [...flagged, fkey] })}
                className={clsx("ml-auto flex h-9 items-center gap-1 rounded-full px-2 text-xs", flagged.includes(fkey) && "text-bad")}
              >
                <Flag size={14} /> {flagged.includes(fkey) ? t("flagged") : t("flag")}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
