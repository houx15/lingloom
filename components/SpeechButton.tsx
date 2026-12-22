"use client";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { CircleAlert, LoaderCircle, Play, Square, Volume2 } from "lucide-react";
import clsx from "clsx";
import { speak, stopSpeaking, type SpeechPhase } from "@/lib/speech";
import type { LangCode } from "@/lib/types";
import { spokenWord } from "./readerText";

type Playback = { phase: SpeechPhase; index: number; chain: boolean };
const idle: Playback = { phase: "idle", index: -1, chain: false };

/** One owner per playback. A different control can interrupt us, even in a sheet. */
export function useSpeechPlayback(trackWords = false) {
  const [state, setState] = useState(idle);
  const current = useRef(idle);
  const [range, setRange] = useState<[number, number] | null>(null);

  useEffect(() => () => {
    if (current.current.phase === "playing" || current.current.phase === "loading") stopSpeaking();
  }, []);

  function play(lines: string[], lang: LangCode, rate: number, index = 0, chain = false) {
    const active = current.current;
    // The top-level retry resumes the failed sentence, including in Play all.
    if (chain && active.phase === "error") {
      index = active.index;
      chain = active.chain;
    }
    // A second tap cancels even before React renders the loading state.
    if ((active.index === index || chain) && (active.phase === "loading" || active.phase === "playing")) {
      stopSpeaking();
      return;
    }
    function start(i: number) {
      speak(lines[i], lang, rate, (stopped) => {
        if (!stopped && chain && i + 1 < lines.length) start(i + 1);
      }, trackWords ? setRange : undefined, (phase) => {
        current.current = phase === "idle" ? idle : { phase, index: i, chain };
        setState(current.current);
      });
    }
    if (lines[index]) start(index);
  }
  return { ...state, range, play };
}

type ControlProps = {
  label: string;
  className: string;
  size: number;
  showLabel?: boolean;
  playIcon?: boolean;
};

export function SpeechControl({ phase, onClick, label, size, className, showLabel, playIcon }: ControlProps & {
  phase: SpeechPhase;
  onClick: () => void;
}) {
  const t = useTranslations("reader");
  const loading = phase === "loading";
  const playing = phase === "playing";
  const error = phase === "error";
  const title = loading ? t("loadingAudio") : playing ? t("stop") : error ? t("retryAudio") : label;
  const Icon = loading ? LoaderCircle : playing ? Square : error ? CircleAlert : playIcon ? Play : Volume2;
  return (
    <button
      type="button"
      data-speech={phase}
      aria-label={title}
      aria-busy={loading}
      title={title}
      onClick={onClick}
      className={clsx(
        className,
        "touch-manipulation transition-transform active:scale-90 active:brightness-75",
        error && "!bg-bad-soft !text-bad",
        playing && "!bg-sound-ink !text-surface",
      )}
    >
      <span aria-hidden className="relative inline-grid shrink-0 place-items-center">
        <Icon size={size} className={clsx(loading && "animate-spin", playing && "fill-current")} />
        {loading && <Square size={Math.round(size * 0.4)} className="absolute fill-current" />}
      </span>
      {showLabel && title}
      <span className="sr-only" role="status">{phase === "idle" ? "" : playing ? t("playingAudio") : title}</span>
    </button>
  );
}

export function SpeechButton({ text, lang, reading, rate = 1, ...props }: ControlProps & {
  text: string;
  lang: LangCode;
  reading?: string;
  rate?: number;
}) {
  const spoken = spokenWord(text, lang, reading);
  return <SingleSpeech key={lang + spoken} {...props} text={spoken} lang={lang} rate={rate} />;
}

function SingleSpeech({ text, lang, rate, ...props }: ControlProps & { text: string; lang: LangCode; rate: number }) {
  const { phase, play } = useSpeechPlayback();
  return <SpeechControl {...props} phase={phase} onClick={() => play([text], lang, rate)} />;
}
