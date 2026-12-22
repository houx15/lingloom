"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import clsx from "clsx";
import { Check, Pause, Play, TextCursorInput, ThumbsDown, ThumbsUp, Trash2, X } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { Button, Card, Pill, Progress, Segmented, Toggle } from "@/components/ui";
import { Reader, sentenceText } from "@/components/Reader";
import { WordSheet } from "@/components/WordSheet";
import { PipelineLoader } from "@/components/PipelineLoader";
import { Exercise } from "@/components/Exercise";
import { AskAI } from "@/components/AskAI";
import { Breakdown } from "@/components/Breakdown";
import { CustomWordSheet } from "@/components/CustomWordSheet";
import { AidedInput } from "@/components/AidedInput";
import { Mascot } from "@/components/Mascot";
import { Tip } from "@/components/Tip";
import { todayKey, useApp, type SessionStep } from "@/lib/store";
import { LANG_META, pickText } from "@/lib/content";
import { THEMES } from "@/lib/content/themes";
import { useL } from "@/lib/l10n";
import { speak, stopSpeaking } from "@/lib/speech";
import { mockCorrect, type Correction } from "@/lib/correct";
import { gradeOutput } from "@/lib/ai";
import { sessionSize } from "@/lib/core/sizing";
import { clockElapsed, clockMinutes, clockTick } from "@/lib/core/activeTime";
import { LANG_FONT, LANG_VAR } from "@/lib/langStyle";
import { buildKnownLemmas, claimGenerationStart, dictionaryMatch, fetchGeneratedText, generatedWordToCustomWord, generateText, generationFailureKind, resetGenerationStart, resolveText, resolveTokenWord } from "@/lib/generate";
import type { GenerateProgress } from "@/lib/generate";
import type { LangCode, Word } from "@/lib/types";

const STEPS: SessionStep[] = ["reading", "grammar", "words", "output", "done"];
const activeGenerationRequests = new Map<string, AbortController>();

export default function Session() {
  const t = useTranslations("session");
  const tc = useTranslations("common");
  const tp = useTranslations("pipeline");
  const router = useRouter();
  const app = useApp();
  const s = app.session;
  const text = s?.textId ? resolveText(s.textId) : undefined;
  const hasText = Boolean(text);
  const sessionKey = s ? `${s.startedAt}:${s.lang}:${s.topic}:${s.genAttempt ?? 0}` : "";
  const [progressBySession, setProgressBySession] = useState<Record<string, GenerateProgress[]>>({});
  const [textLookup, setTextLookup] = useState<{ id: string; status: "loading" | "missing" | "ready" }>({ id: "", status: "loading" });
  const events = progressBySession[sessionKey] ?? [];
  const generationStarted = useRef<string | null>(null);
  const generationKey = s?.step === "generating" && !s.textId
    ? `${s.startedAt}:${s.lang}:${s.topic}:${s.genAttempt ?? 0}`
    : null;

  useEffect(() => {
    if (!s?.textId || hasText) return;
    let active = true;
    setTextLookup({ id: s.textId, status: "loading" });
    void fetchGeneratedText(s.textId).then((saved) => {
      if (active) setTextLookup({ id: s.textId, status: saved ? "ready" : "missing" });
    });
    return () => { active = false; };
  }, [s?.textId, hasText]);

  useEffect(() => {
    if (!s) {
      router.replace("/learn");
      return;
    }
    if (s.step !== "generating" && !hasText &&
      textLookup.id === s.textId && textLookup.status === "missing") router.replace("/learn");
  }, [s, hasText, textLookup, router]);

  // One request per attempt. The effect is keyed to the attempt alone and reads everything else from
  // the store, so a session update that is not about the generation (a timer tick, the screen turning
  // off and on) never aborts and restarts an in-flight request.
  useEffect(() => {
    if (!generationKey) return;
    const first = useApp.getState().session;
    if (!first || first.generationStatus === "rejected" || first.failureKind) return;
    if (activeGenerationRequests.has(generationKey)) return;
    if (!claimGenerationStart(generationStarted, generationKey)) return;
    const controller = new AbortController();
    activeGenerationRequests.set(generationKey, controller);
    const { startedAt, genAttempt, lang, topic } = first;
    void generateText({
      lang,
      uiLang: useApp.getState().uiLang,
      themeNo: first.themeNo,
      topic,
      genre: first.genre as "story" | "dialog" | "diary" | "intro" | "any",
      knownLemmas: buildKnownLemmas(lang, useApp.getState().wordStatus, useApp.getState().customWords),
      ...(first.seriesSummary ? { seriesSummary: first.seriesSummary } : {}),
    }, (event) => setProgressBySession((current) => ({
      ...current,
      [generationKey]: [...(current[generationKey] ?? []), event],
    })), controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      const store = useApp.getState();
      const current = store.session;
      if (!current || current.startedAt !== startedAt || current.lang !== lang || current.topic !== topic || current.genAttempt !== genAttempt) return;
      const failureKind = generationFailureKind(result);
      if (failureKind === "unavailable") {
        const done = doneTextIds(lang);
        const sample = pickText(lang, topic, done);
        store.setSession({
          textId: sample.id,
          generationStatus: "unavailable",
          fallbackReason: "unavailable",
          failureKind: undefined,
          ...(done.includes(sample.id) ? { reread: true } : {}),
        });
        return;
      }
      if (failureKind) {
        store.setSession({ generationStatus: "failed", failureKind });
        return;
      }
      if ("error" in result) {
        return;
      }
      if (result.status === "rejected") {
        store.setSession({ generationStatus: "rejected", fallbackReason: "rejected" });
        return;
      }
      if (result.text && (result.status === "ok" || result.status === "fallback")) {
        store.addGeneratedText(result.text);
        store.setSession({
          textId: result.text.id,
          generationStatus: result.status,
        });
        return;
      }
      store.setSession({ generationStatus: "failed", failureKind: "failed" });
    }).finally(() => {
      if (activeGenerationRequests.get(generationKey) === controller) {
        activeGenerationRequests.delete(generationKey);
      }
    });
    return () => {
      controller.abort();
      resetGenerationStart(generationStarted, generationKey);
      if (activeGenerationRequests.get(generationKey) === controller) {
        activeGenerationRequests.delete(generationKey);
      }
    };
  }, [generationKey]);
  // Study time counts only while the page is visible; the running total is saved with the session,
  // so a session left overnight and resumed the next day does not turn into hours of "study".
  useEffect(() => {
    const syncClock = () => {
      const current = useApp.getState().session;
      if (!current || current.step === "done") return;
      const next = clockTick({ activeMs: current.activeMs ?? 0, resumedAt: current.resumedAt ?? null }, document.visibilityState === "visible", Date.now());
      useApp.getState().setSession({ activeMs: next.activeMs, resumedAt: next.resumedAt ?? undefined });
    };
    const pauseClock = () => {
      const current = useApp.getState().session;
      if (!current?.resumedAt) return;
      useApp.getState().setSession({
        activeMs: clockElapsed({ activeMs: current.activeMs ?? 0, resumedAt: current.resumedAt }, Date.now()),
        resumedAt: undefined,
      });
    };
    // A stretch still marked as running was left behind by a page that was killed without a
    // visibility event; its end is unknown, so it is dropped rather than counted up to now.
    if (useApp.getState().session?.resumedAt !== undefined) useApp.getState().setSession({ resumedAt: undefined });
    document.addEventListener("visibilitychange", syncClock);
    syncClock();
    return () => {
      document.removeEventListener("visibilitychange", syncClock);
      pauseClock();
    };
  }, []);
  if (!s) return null;
  if (s.step !== "generating" && !text) {
    return <div className="flex min-h-dvh items-center justify-center text-sm text-ink-2">
      {textLookup.id !== s.textId || textLookup.status === "loading" ? "Loading…" : null}
    </div>;
  }

  const themeNo = text?.focus.themeNo ?? s.themeNo ?? 1;
  const theme = THEMES[s.lang][themeNo - 1] ?? THEMES[s.lang][0];
  const where = `${LANG_META[s.lang].name[app.uiLang]} · ${tc("themeN", { n: theme.no })} · ${t(`step_${s.step}`)}`;
  const idx = STEPS.indexOf(s.step);
  const go = (step: SessionStep) => {
    app.setSession({ step });
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar
        where={where}
        close={() => {
          stopSpeaking();
          router.push("/today");
        }}
        right={<span className="pr-3 text-xs text-ink-3">{t("autosaved")}</span>}
      />
      {s.generationStatus === "fallback" && (
        <p className="mx-5 mb-3 rounded-xl bg-near-soft p-3 text-sm text-near">{tp("aboveLevel")}</p>
      )}
      {s.fallbackReason && s.fallbackReason !== "rejected" && (
        <p className="mx-5 mb-3 rounded-xl bg-surface p-3 text-sm text-ink-2">
          {s.reread ? tp("sampleReread") : <>{tp("sampleFallback")} · {s.fallbackReason === "unavailable"
            ? tp("reason_unavailable")
            : s.fallbackReason === "failed"
            ? tp("reason_failed")
            : tp("reason_error")}</>}
        </p>
      )}
      {s.step !== "generating" && s.step !== "done" && (
        <div className="px-5 pb-2">
          <Progress value={(idx + 1) / (STEPS.length - 1)} tone="vocab" />
        </div>
      )}
      {s.step === "generating" && (
        <PipelineLoader
          text={text}
          lang={s.lang}
          events={events}
          status={s.generationStatus}
          failureKind={s.failureKind}
          ready={Boolean(text) && s.generationStatus !== "rejected"}
          onReady={() => go("reading")}
          onRetry={() => app.setSession({
            genAttempt: (s.genAttempt ?? 0) + 1,
            generationStatus: undefined,
            failureKind: undefined,
          })}
          onReadSample={() => {
            const failureKind = s.failureKind;
            if (!failureKind) return;
            const done = doneTextIds(s.lang);
            const sample = pickText(s.lang, s.topic, done);
            app.setSession({
              textId: sample.id,
              fallbackReason: failureKind === "rate_limited" ? "error" : failureKind,
              failureKind: undefined,
              ...(done.includes(sample.id) ? { reread: true } : {}),
            });
          }}
          onRestart={() => {
            app.setSession(null);
            router.push("/learn");
          }}
        />
      )}
      {s.step === "reading" && <ReadingStep onNext={() => go("grammar")} />}
      {s.step === "grammar" && <GrammarStep onNext={() => go("words")} />}
      {s.step === "words" && <WordsStep onNext={() => go("output")} />}
      {s.step === "output" && <OutputStep onNext={() => go("done")} />}
      {s.step === "done" && <DoneStep />}
    </div>
  );
}

/** Sample texts the learner has already finished, so the fallback picks an unread one first. */
function doneTextIds(lang: LangCode) {
  return useApp.getState().library.filter((entry) => entry.lang === lang).map((entry) => entry.textId);
}

function useSessionText() {
  const s = useApp((x) => x.session)!;
  const text = resolveText(s.textId)!;
  const generatedWords = "words" in text ? text.words : {};
  return { s, text, lang: s.lang, generatedWords };
}

function ReadingStep({ onNext }: { onNext: () => void }) {
  const t = useTranslations("session");
  const tr = useTranslations("reader");
  const { s, text, lang, generatedWords } = useSessionText();
  const app = useApp();
  const [word, setWord] = useState<Word | null>(null);
  const wordSentence = word
    ? text.sentences.find((sentence) =>
      sentence.tokens.some((token) => token.w === `${lang}:${word.sourceWordId ?? word.id}`)
    )
    : undefined;
  const [unknown, setUnknown] = useState<string | null>(null);
  const [playing, setPlaying] = useState<number | null>(null);
  const [activeRange, setActiveRange] = useState<[number, number] | null>(null);
  const [rate, setRate] = useState(1);
  const stopRef = useRef(false);

  const playFrom = (i: number, chain: boolean) => {
    if (i >= text.sentences.length) {
      setPlaying(null);
      setActiveRange(null);
      return;
    }
    setPlaying(i);
    setActiveRange(null);
    speak(sentenceText(text.sentences[i], lang), lang, rate * 0.95, () => {
      if (stopRef.current) return;
      if (chain) playFrom(i + 1, true);
      else setPlaying(null);
    }, (range) => setActiveRange(range));
  };
  const stop = () => {
    stopRef.current = true;
    stopSpeaking();
    setPlaying(null);
    setActiveRange(null);
  };
  useEffect(() => () => {
    stopRef.current = true;
    stopSpeaking();
  }, []);
  const fb = app.feedback[`text:${text.id}`];

  return (
    <div className="flex-1 px-5 pb-8">
      <div className="flex items-center gap-2">
        <Pill tone="vocab">{s.topic}</Pill>
        <Pill>{t(`genre_${text.genre}`)}</Pill>
      </div>
      <div className="mt-3">
        <Tip id="reader">{tr("tip")}</Tip>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {!app.silent && (
          <>
            <button
              onClick={() => (playing !== null ? stop() : ((stopRef.current = false), playFrom(0, true)))}
              className="flex min-h-11 items-center gap-2 rounded-2xl bg-sound-ink px-4 text-sm font-semibold text-surface"
            >
              {playing !== null ? <Pause size={16} /> : <Play size={16} />} {playing !== null ? tr("stop") : tr("playAll")}
            </button>
            <div className="w-28">
              <Segmented value={rate} onChange={setRate} options={[{ value: 0.75, label: "0.75×" }, { value: 1, label: "1×" }]} />
            </div>
          </>
        )}
      </div>

      <div className="mb-3 rounded-2xl bg-surface-2 p-2">
        {lang === "ja" && (
          <Segmented
            value={app.furigana}
            onChange={(v) => app.set({ furigana: v })}
            options={[{ value: "all", label: tr("furiAll") }, { value: "new", label: tr("furiNew") }, { value: "none", label: tr("furiNone") }]}
          />
        )}
        {lang === "es" && (
          <label className="flex items-center justify-between px-2 text-sm">
            {tr("stress")}
            <Toggle checked={app.showStress} onChange={(v) => app.set({ showStress: v })} label={tr("stress")} />
          </label>
        )}
        {lang === "fr" && (
          <label className="flex items-center justify-between px-2 text-sm">
            {tr("silent")}
            <Toggle checked={app.showSilent} onChange={(v) => app.set({ showSilent: v })} label={tr("silent")} />
          </label>
        )}
        {lang !== "ja" && (
          <label className="flex items-center justify-between px-2 text-sm">
            <span>
              {tr("gender")} <span className="gender-m ml-1 text-xs">m</span> <span className="gender-f ml-1 text-xs">f</span>
            </span>
            <Toggle checked={app.showGender} onChange={(v) => app.set({ showGender: v })} label={tr("gender")} />
          </label>
        )}
      </div>

      <Reader
        sentences={text.sentences}
        lang={lang}
        words={generatedWords}
        onWord={setWord}
        onUnknown={setUnknown}
        playing={playing}
        activeRange={activeRange}
        onPlay={(i) => ((stopRef.current = false), playFrom(i, false))}
        textKey={text.id}
      />

      <div className="mt-4 flex items-center justify-center gap-3 text-sm text-ink-2">
        {tr("likeText")}
        <button aria-label="up" onClick={() => app.rate(`text:${text.id}`, "up")} className={clsx("flex h-11 w-11 items-center justify-center rounded-full", fb === "up" ? "bg-ok-soft text-ok" : "bg-surface")}>
          <ThumbsUp size={18} />
        </button>
        <button aria-label="down" onClick={() => app.rate(`text:${text.id}`, "down")} className={clsx("flex h-11 w-11 items-center justify-center rounded-full", fb === "down" ? "bg-bad-soft text-bad" : "bg-surface")}>
          <ThumbsDown size={18} />
        </button>
      </div>

      <Button block tone="vocab" className="mt-6" onClick={() => { stop(); onNext(); }}>
        {t("toGrammar")}
      </Button>
      <WordSheet
        word={word}
        lang={lang}
        onClose={() => setWord(null)}
        sourceSentence={wordSentence ? sentenceText(wordSentence, lang) : undefined}
      />
      <CustomWordSheet key={unknown ?? "unknown-word"} surface={unknown} lang={lang} onClose={() => setUnknown(null)} />
    </div>
  );
}

function GrammarStep({ onNext }: { onNext: () => void }) {
  const t = useTranslations("session");
  const L = useL();
  const { s, text, lang, generatedWords } = useSessionText();
  const app = useApp();
  const anchor = useApp((x) => x.anchor);
  const exercises = text.focus.exercises.slice(0, sessionSize(anchor).exercises + 1);
  const [phase, setPhase] = useState<"learn" | "practice">(s.exerciseIdx > 0 ? "practice" : "learn");
  const [askOpen, setAskOpen] = useState(false);
  const [askPrefill, setAskPrefill] = useState<string | undefined>();
  const i = s.exerciseIdx;
  const ex = exercises[i];
  const mnKey = `mn:grammar:${text.focus.themeNo}:${lang}`;
  const ex0 = text.sentences[text.focus.exampleIdx];

  if (phase === "learn") {
    return (
      <div className="flex-1 px-5 pb-8">
        <h2 className="text-xl font-bold">{L(text.focus.title)}</h2>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {Object.values(text.focus.tags).map((tag, k) => (
            <Pill key={k} tone="grammar">{L(tag)}</Pill>
          ))}
        </div>
        <div className="mt-4">
          <Reader sentences={text.sentences} lang={lang} words={generatedWords} highlightGrammar textKey={text.id} />
        </div>
        <Card tone="grammar" className="mt-4">
          <p className="text-xs font-semibold text-grammar-ink">{t("explain")}</p>
          <p className="mt-1 text-[15px] leading-relaxed">{L(text.focus.explanation)}</p>
          <p className={clsx("mt-3 rounded-xl bg-surface p-2 text-lg", LANG_FONT[lang])}>{sentenceText(ex0, lang)}</p>
          <p className="mt-1 text-xs text-ink-2">{L(ex0.tr)}</p>
        </Card>
        <button onClick={() => { setAskPrefill(undefined); setAskOpen(true); }} className="mt-2 min-h-11 rounded-xl px-2 text-sm font-semibold text-grammar-ink">{t("askAI")}</button>
        {text.focus.breakdowns && <Breakdown items={text.focus.breakdowns} sentences={text.sentences} lang={lang} />}
        {text.focus.mnemonic && (
          <Card tone="vocab" className="mt-3">
            <p className="text-xs font-semibold text-vocab-ink">{t("mnemonic")}</p>
            <p className="mt-1 text-[15px]">{L(text.focus.mnemonic)}</p>
            <div className="mt-2 flex gap-1 text-vocab-ink">
              <button aria-label="up" onClick={() => app.rate(mnKey, "up")} className={clsx("flex h-9 w-9 items-center justify-center rounded-full", app.feedback[mnKey] === "up" && "bg-surface")}><ThumbsUp size={15} /></button>
              <button aria-label="down" onClick={() => app.rate(mnKey, "down")} className={clsx("flex h-9 w-9 items-center justify-center rounded-full", app.feedback[mnKey] === "down" && "bg-surface")}><ThumbsDown size={15} /></button>
            </div>
          </Card>
        )}
        <Button block tone="grammar" className="mt-6" onClick={exercises.length ? () => setPhase("practice") : onNext}>
          {exercises.length ? t("practiceN", { n: exercises.length }) : t("toWords")}
        </Button>
        <AskAI
          open={askOpen}
          onClose={() => setAskOpen(false)}
          focus={text.focus}
          lang={lang}
          sentences={text.sentences}
          prefill={askPrefill}
        />
      </div>
    );
  }

  return (
    <div className="flex-1 px-5 pb-8">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-sm text-ink-3">{t("exerciseOf", { i: Math.min(i + 1, exercises.length), n: exercises.length })}</p>
        <button onClick={() => { setAskPrefill(undefined); setAskOpen(true); }} className="min-h-11 rounded-xl px-2 text-sm font-semibold text-grammar-ink">{t("askAIShort")}</button>
      </div>
      {!ex && (
        <Button block tone="grammar" onClick={onNext}>
          {t("toWords")}
        </Button>
      )}
      {ex && (
        <Exercise
          key={i}
          ex={ex}
          lang={lang}
          onDone={(ok) => {
            if (i + 1 >= exercises.length) {
              app.setSession({ exerciseIdx: i + 1, correct: s.correct + (ok ? 1 : 0) });
              onNext();
            } else app.setSession({ exerciseIdx: i + 1, correct: s.correct + (ok ? 1 : 0) });
          }}
          onAsk={(question) => { setAskPrefill(question); setAskOpen(true); }}
        />
      )}
      <AskAI
        open={askOpen}
        onClose={() => setAskOpen(false)}
        focus={text.focus}
        lang={lang}
        sentences={text.sentences}
        prefill={askPrefill}
      />
    </div>
  );
}

function WordsStep({ onNext }: { onNext: () => void }) {
  const t = useTranslations("session");
  const L = useL();
  const { text, lang, generatedWords } = useSessionText();
  const app = useApp();
  const statusMap = useApp((x) => x.wordStatus);
  const customWords = useApp((x) => x.customWords);
  const newWords = useMemo(() => {
    const ids: { w: Word; si: number }[] = [];
    text.sentences.forEach((s, si) =>
      s.tokens.forEach((tok) => {
        const w = resolveTokenWord(tok, lang, generatedWords, customWords);
        if (
          w &&
          (statusMap[`${lang}:${w.sourceWordId ?? w.id}`] ?? w.status) === "new" &&
          !ids.find((x) => x.w.id === w.id)
        ) ids.push({ w, si });
      }),
    );
    return ids;
  }, [text, lang, generatedWords, customWords, statusMap]);
  const moreWords = useMemo(() => {
    const seen = new Set(newWords.map(({ w }) => w.id));
    const found: { w: Word; si: number }[] = [];
    text.sentences.forEach((sentence, si) => sentence.tokens.forEach((token) => {
      const word = resolveTokenWord(token, lang, generatedWords, customWords);
      const status = word
        ? statusMap[`${lang}:${word.sourceWordId ?? word.id}`] ?? word.status
        : "new";
      if (word && !seen.has(word.id) && (status === "learning" || status === "mastered")) {
        seen.add(word.id);
        found.push({ w: word, si });
      }
    }));
    return found;
  }, [newWords, text, lang, generatedWords, customWords, statusMap]);
  const [choice, setChoice] = useState<Record<string, "add" | "known" | "remove">>({});
  const [moreChoice, setMoreChoice] = useState<Record<string, boolean>>({});
  const count = newWords.filter((x) => (choice[x.w.id] ?? "add") === "add").length + moreWords.filter(({ w }) => moreChoice[w.id]).length;
  const setStatus = (word: Word, sentenceIdx: number, status: "learning" | "mastered") => {
    const staticWord = dictionaryMatch(lang, word);
    const generated = Object.values(generatedWords).find((candidate) =>
      candidate.lemma.normalize("NFC").toLowerCase() === word.lemma.normalize("NFC").toLowerCase()
    );
    const sourceWordId = generated?.sourceWordId ?? generated?.id ?? word.sourceWordId ?? word.id;
    if (!generated || staticWord) {
      app.setWordStatus(lang, staticWord?.id ?? sourceWordId, status);
      return;
    }
    const customWord = generatedWordToCustomWord(
      generated,
      lang,
      app.uiLang,
      sentenceText(text.sentences[sentenceIdx], lang),
      customWords,
    );
    if (customWord) app.upsertGeneratedWord(customWord);
    app.setWordStatus(lang, sourceWordId, status);
  };

  return (
    <div className="flex-1 px-5 pb-8">
      <h2 className="text-xl font-bold">{t("wordsTitle", { n: newWords.length })}</h2>
      <p className="mt-1 text-sm text-ink-2">{t("wordsSub")}</p>
      <div className="mt-4 space-y-2">
        {newWords.map(({ w, si }) => {
          const c = choice[w.id] ?? "add";
          return (
            <Card key={w.id} className={clsx(c === "remove" && "opacity-50")}>
              <div className="flex items-start gap-3">
                <div className="flex-1">
                  <p className={clsx("text-lg font-semibold", LANG_FONT[lang])}>
                    {w.lemma} {w.reading && w.reading !== w.lemma && <span className="text-sm font-normal text-ink-3">{w.reading}</span>}
                  </p>
                  <p className="text-sm">{L(w.gloss)}</p>
                  <p className={clsx("mt-1 text-xs text-ink-3", LANG_FONT[lang])}>“{sentenceText(text.sentences[si], lang)}”</p>
                </div>
                <div className="flex flex-col gap-1">
                  <button onClick={() => setChoice((x) => ({ ...x, [w.id]: c === "known" ? "add" : "known" }))} className={clsx("min-h-9 rounded-xl px-2 text-xs", c === "known" ? "bg-vocab-ink text-surface" : "bg-surface-2")}>
                    {t("known")}
                  </button>
                  <button aria-label={t("remove")} onClick={() => setChoice((x) => ({ ...x, [w.id]: c === "remove" ? "add" : "remove" }))} className="flex min-h-9 items-center justify-center rounded-xl bg-surface-2 text-ink-3">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
      {moreWords.length > 0 && (
        <div className="mt-5">
          <h3 className="mb-2 text-sm font-semibold">{t("moreWords")}</h3>
          <div className="flex flex-wrap gap-2">
            {moreWords.map(({ w }) => (
              <button key={w.id} onClick={() => setMoreChoice((current) => ({ ...current, [w.id]: !current[w.id] }))} className={clsx("min-h-11 rounded-2xl border px-3 text-sm", moreChoice[w.id] ? "border-vocab-ink bg-vocab-soft text-vocab-ink" : "border-line bg-surface")}>
                <span className={LANG_FONT[lang]}>{w.lemma}</span> · {L(w.gloss)}
              </button>
            ))}
          </div>
        </div>
      )}
      <Button
        block
        tone="vocab"
        className="mt-6"
        onClick={() => {
          newWords.forEach(({ w, si }) => {
            const c = choice[w.id] ?? "add";
            if (c === "add") setStatus(w, si, "learning");
            if (c === "known") setStatus(w, si, "mastered");
          });
          moreWords.forEach(({ w, si }) => { if (moreChoice[w.id]) setStatus(w, si, "learning"); });
          app.setSession({ newCount: newWords.length });
          onNext();
        }}
      >
        <Check size={18} /> {t("addN", { n: count })}
      </Button>
    </div>
  );
}

function OutputStep({ onNext }: { onNext: () => void }) {
  const t = useTranslations("session");
  const tc = useTranslations("common");
  const L = useL();
  const { s, text, lang } = useSessionText();
  const app = useApp();
  const [value, setValue] = useState(s.output ?? "");
  const [res, setRes] = useState<Correction | null>(null);
  const [live, setLive] = useState(false);
  const [checking, setChecking] = useState(false);
  const requestId = useRef(0);
  const fbKey = `corr:${text.id}`;
  const check = async () => {
    const id = ++requestId.current;
    setChecking(true);
    const result = await gradeOutput(
      lang,
      app.uiLang,
      text.focus,
      value,
      text.sentences,
      true,
      L(text.focus.outputTask),
    );
    if (id !== requestId.current) return;
    setRes(result ?? mockCorrect(lang, value, text.focus));
    setLive(result !== null);
    setChecking(false);
  };

  return (
    <div className="flex-1 px-5 pb-8">
      <h2 className="text-xl font-bold">{t("outputTitle")}</h2>
      <Card tone="output" className="mt-3">
        <p className="text-[15px]">{L(text.focus.outputTask)}</p>
      </Card>
      <div className="mt-4">
        <AidedInput lang={lang} value={value} onChange={(v) => { requestId.current += 1; setChecking(false); setValue(v); setRes(null); setLive(false); app.setSession({ output: v }); }} rows={3} placeholder={t("outputPh")} />
      </div>
      {text.focus.outputSample && (
        <button className="mt-1 flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm text-ink-2" onClick={() => setValue(text.focus.outputSample)}>
          <TextCursorInput size={16} /> {t("fillSample")}
        </button>
      )}
      {res && (
        <div className="mt-4 animate-rise space-y-2">
          <div className={clsx("flex items-center gap-2 rounded-2xl p-3", res.is_correct ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad")}>
            {res.is_correct ? <Check size={18} /> : <X size={18} />}
            <span className="font-semibold">{res.is_correct ? t("correct") : t("hasErrors", { n: res.errors.length })}</span>
            <Pill tone={live ? "output" : "ink"}>{tc(live ? "aiBadge" : "exampleBadge")}</Pill>
          </div>
          {!res.is_correct && (
            <Card>
              <p className="text-xs text-ink-3">{t("corrected")}</p>
              <p className={clsx("text-lg", LANG_FONT[lang])}>{res.corrected}</p>
              {res.errors.map((e, k) => (
                <div key={k} className="mt-2 rounded-xl bg-surface-2 p-2 text-sm">
                  <span className="mr-1 rounded bg-bad-soft px-1 text-bad line-through">{e.span}</span>
                  {L(e.explanation)}
                </div>
              ))}
              <p className="mt-2 text-xs text-ink-3">{t("errorCard", { n: res.errors.length })}</p>
            </Card>
          )}
          {res.naturalness && <p className="text-sm text-ink-2">{L(res.naturalness)}</p>}
          <div className="flex items-center gap-2 text-sm text-ink-2">
            {t("likeCorrection")}
            <button aria-label="up" onClick={() => app.rate(fbKey, "up")} className={clsx("flex h-10 w-10 items-center justify-center rounded-full", app.feedback[fbKey] === "up" ? "bg-ok-soft text-ok" : "bg-surface")}><ThumbsUp size={16} /></button>
            <button aria-label="down" onClick={() => app.rate(fbKey, "down")} className={clsx("flex h-10 w-10 items-center justify-center rounded-full", app.feedback[fbKey] === "down" ? "bg-bad-soft text-bad" : "bg-surface")}><ThumbsDown size={16} /></button>
          </div>
        </div>
      )}
      {res ? (
        <Button block tone="output" className="mt-6" onClick={onNext}>{t("finish")}</Button>
      ) : (
        <Button block tone="output" className="mt-6" disabled={!value.trim() || checking} onClick={check}>
          {checking && <Mascot mood="thinking" size={24} />}
          {checking ? tc("checking") : t("submit")}
        </Button>
      )}
      {!res && <button className="mt-2 min-h-11 w-full text-sm text-ink-3" onClick={onNext}>{t("skipOutput")}</button>}
    </div>
  );
}

function DoneStep() {
  const t = useTranslations("session");
  const router = useRouter();
  const app = useApp();
  const { s, text, lang } = useSessionText();
  const [celebrate, setCelebrate] = useState(true);
  const minutes = clockMinutes(clockElapsed({ activeMs: s.activeMs ?? 0, resumedAt: s.resumedAt ?? null }, Date.now()));
  const newCount = s.newCount ?? 0;
  const saved = useRef(false);
  useEffect(() => {
    if (saved.current || s.saved) return;
    saved.current = true;
    app.setSession({ saved: true });
    app.markDone("A", minutes, lang);
    app.recordNewWords(lang, newCount);
    const series = app.library.filter((e) => e.topic === s.topic && e.lang === lang).length;
    app.addLibrary({ id: `${Date.now()}`, textId: text.id, lang, topic: s.topic, date: todayKey(), theme: text.focus.themeNo, newWords: newCount, series: series + 1 });
  }, [app, minutes, s.topic, s.saved, lang, text, newCount]);
  useEffect(() => {
    const id = window.setTimeout(() => setCelebrate(false), 1800);
    return () => clearTimeout(id);
  }, []);
  const exTotal = text.focus.exercises.length;

  return (
    <div className="flex flex-1 flex-col items-center px-5 pb-8 pt-6 text-center" onClick={() => setCelebrate(false)}>
      <Mascot mood={celebrate ? "celebrate" : "happy"} size={120} accent={LANG_VAR[lang]} />
      <h2 className="mt-4 text-2xl font-bold">{t("doneTitle")}</h2>
      <p className="mt-1 text-ink-2">{t("doneSub", { topic: s.topic })}</p>
      <div className="mt-6 grid w-full grid-cols-3 gap-2">
        <Card><p className="text-xl font-bold">{minutes}</p><p className="text-[11px] text-ink-3">{t("doneMin")}</p></Card>
        <Card tone="vocab"><p className="text-xl font-bold">{newCount}</p><p className="text-[11px] text-ink-3">{t("doneWords")}</p></Card>
        <Card tone="grammar"><p className="text-xl font-bold">{exTotal ? `${s.correct}/${Math.min(exTotal, s.exerciseIdx || exTotal)}` : "—"}</p><p className="text-[11px] text-ink-3">{t("doneEx")}</p></Card>
      </div>
      <div className="flex-1" />
      <div className="mt-8 w-full space-y-2">
        <Button block onClick={() => router.push("/today")}>{t("backHome")}</Button>
        <Button block variant="secondary" onClick={() => router.push("/learn")}>{t("continueSeries")}</Button>
      </div>
    </div>
  );
}
