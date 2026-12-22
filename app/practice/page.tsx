"use client";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import clsx from "clsx";
import { Check, Mic, Play, Square, X } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { Button, Card, Pill, Segmented } from "@/components/ui";
import { AidedInput } from "@/components/AidedInput";
import { Mascot } from "@/components/Mascot";
import { sentenceText } from "@/components/Reader";
import { useApp } from "@/lib/store";
import { useActive } from "@/lib/hooks";
import { TEXTS } from "@/lib/content";
import { MINIMAL_PAIRS } from "@/lib/content/intro";
import { mockCorrect, type Correction } from "@/lib/correct";
import { gradeOutput } from "@/lib/ai";
import { useL } from "@/lib/l10n";
import { SpeechButton } from "@/components/SpeechButton";
import { spokenSentence } from "@/components/readerText";
import { transcribe } from "@/lib/speech";
import { alignPronunciation, PRON_SCORE_LANGS } from "@/lib/core/pronounce";
import { supabase } from "@/lib/supabase";
import { LANG_FONT } from "@/lib/langStyle";

export default function PracticePage() {
  return (
    <Suspense>
      <Practice />
    </Suspense>
  );
}

function Practice() {
  const t = useTranslations("practice");
  const router = useRouter();
  const params = useSearchParams();
  const { code, langName, theme } = useActive();
  const tc = useTranslations("common");
  const [tab, setTab] = useState<"output" | "sound">(params.get("tab") === "sound" ? "sound" : "output");
  const app = useApp();
  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar where={`${langName} · ${tc("themeN", { n: theme.no })} · ${t("where")}`} close={() => router.push("/today")} />
      <div className="px-5">
        <Segmented value={tab} onChange={setTab} options={[{ value: "output", label: t("tabOutput") }, { value: "sound", label: t("tabSound") }]} />
      </div>
      <div className="flex flex-1 flex-col px-5 pb-8 pt-4">
        {tab === "output" ? <OutputPractice /> : app.silent ? <PairsPractice silent /> : <SoundPractice />}
      </div>
      <div className="px-5 pb-6">
        <Button block variant="secondary" onClick={() => { app.markDone("C", app.anchor, code); router.push("/today"); }}>{t("finish")}</Button>
      </div>
    </div>
  );
}

function OutputPractice() {
  const t = useTranslations("practice");
  const ts = useTranslations("session");
  const tc = useTranslations("common");
  const L = useL();
  const { code } = useActive();
  const app = useApp();
  const focus = TEXTS[code][0].focus;
  const [v, setV] = useState("");
  const [res, setRes] = useState<Correction | null>(null);
  const [live, setLive] = useState(false);
  const [checking, setChecking] = useState(false);
  const requestId = useRef(0);
  const check = async () => {
    const id = ++requestId.current;
    setChecking(true);
    const result = await gradeOutput(
      code,
      app.uiLang,
      focus,
      v,
      TEXTS[code][0].sentences,
      true,
      L(focus.outputTask),
    );
    if (id !== requestId.current) return;
    setRes(result ?? mockCorrect(code, v, focus));
    setLive(result !== null);
    setChecking(false);
  };
  return (
    <>
      <Card tone="output">
        <p className="text-xs font-semibold text-output-ink">{t("outputTask")}</p>
        <p className="mt-1">{L(focus.outputTask)}</p>
      </Card>
      <div className="mt-4">
        <AidedInput lang={code} value={v} onChange={(x) => { requestId.current += 1; setChecking(false); setV(x); setRes(null); setLive(false); }} rows={3} />
      </div>
      {res && (
        <div className={clsx("mt-3 animate-rise rounded-2xl p-3 text-sm", res.is_correct ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad")}>
          <p className="flex items-center gap-2 font-semibold">
            {res.is_correct ? <Check size={16} /> : <X size={16} />}
            {res.is_correct ? ts("correct") : ts("hasErrors", { n: res.errors.length })}
            <Pill tone={live ? "output" : "ink"}>{tc(live ? "aiBadge" : "exampleBadge")}</Pill>
          </p>
          {!res.is_correct && <p className={clsx("mt-1 text-base text-ink", LANG_FONT[code])}>{res.corrected}</p>}
          {res.errors.map((e, k) => <p key={k} className="mt-1 text-ink-2">{L(e.explanation)}</p>)}
        </div>
      )}
      <Button block tone="output" className="mt-4" disabled={!v.trim() || checking} onClick={check}>
        {checking && <Mascot mood="thinking" size={24} />}
        {checking ? tc("checking") : ts("submit")}
      </Button>
    </>
  );
}

function SoundPractice() {
  const t = useTranslations("practice");
  const L = useL();
  const { code } = useActive();
  const sentences = TEXTS[code][0].sentences;
  const [si, setSi] = useState(0);
  const [rec, setRec] = useState<"idle" | "recording" | "done" | "denied">("idle");
  const [url, setUrl] = useState<string | null>(null);
  const [recognizing, setRecognizing] = useState(false);
  const [heard, setHeard] = useState<string | null>(null);
  const [recognitionFailed, setRecognitionFailed] = useState(false);
  const [pronunciation, setPronunciation] = useState<ReturnType<typeof alignPronunciation> | null>(null);
  const mr = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const requestId = useRef(0);
  const release = useCallback(() => {
    if (mr.current && mr.current.state !== "inactive") {
      mr.current.onstop = null;
      mr.current.stop();
    }
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    mr.current = null;
  }, []);
  useEffect(() => release, [release]);
  const s = sentences[si];
  const text = sentenceText(s, code);
  const spoken = sentenceText(spokenSentence(s, code), code);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const recognize = async (
    blob: Blob,
    language: typeof code,
    target: string,
    id: number,
  ) => {
    let session = null;
    try {
      const result = await supabase?.auth.getSession();
      session = result?.data.session ?? null;
    } catch {
      if (id === requestId.current) setRecognitionFailed(true);
      return;
    }
    if (id !== requestId.current || !session) return;
    setRecognizing(true);
    setHeard(null);
    setRecognitionFailed(false);
    setPronunciation(null);
    const transcript = await transcribe(blob, language);
    if (id !== requestId.current) return;
    setRecognizing(false);
    if (transcript === null) {
      setRecognitionFailed(true);
      return;
    }
    setHeard(transcript);
    if (PRON_SCORE_LANGS.includes(language)) {
      setPronunciation(alignPronunciation(target, transcript, language));
    }
  };

  const start = async () => {
    requestId.current++;
    const id = requestId.current;
    const language = code;
    const target = text;
    setRecognizing(false);
    setHeard(null);
    setRecognitionFailed(false);
    setPronunciation(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (id !== requestId.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const r = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => {
        const blob = new Blob(chunks, { type: r.mimeType });
        setUrl(URL.createObjectURL(blob));
        stream.getTracks().forEach((tr) => tr.stop());
        streamRef.current = null;
        setRec("done");
        void recognize(blob, language, target, id);
      };
      r.start();
      mr.current = r;
      setRec("recording");
    } catch {
      if (id === requestId.current) setRec("denied");
    }
  };

  const changeSentence = (index: number) => {
    requestId.current++;
    setRecognizing(false);
    setHeard(null);
    setRecognitionFailed(false);
    setPronunciation(null);
    release();
    setSi(index);
    setUrl(null);
    setRec("idle");
  };

  return (
    <>
      <p className="text-sm font-semibold">{t("shadow")}</p>
      <p className="text-xs text-ink-3">{t("shadowSub")}</p>
      <Card tone="sound" className="mt-3">
        <p className={clsx("text-xl leading-relaxed", LANG_FONT[code])}>{text}</p>
        <p className="mt-1 text-sm text-ink-2">{L(s.tr)}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <SpeechButton text={spoken} lang={code} rate={0.9} showLabel label={t("original")} size={16} className="flex min-h-11 items-center gap-2 rounded-2xl bg-surface px-4 text-sm" />
          {rec !== "recording" ? (
            <button onClick={start} className="flex min-h-11 items-center gap-2 rounded-2xl bg-sound-ink px-4 text-sm text-surface"><Mic size={16} />{t("record")}</button>
          ) : (
            <button onClick={() => mr.current?.stop()} className="flex min-h-11 animate-pulse items-center gap-2 rounded-2xl bg-bad px-4 text-sm text-surface"><Square size={14} />{t("stop")}</button>
          )}
          {url && <button onClick={() => new Audio(url).play()} className="flex min-h-11 items-center gap-2 rounded-2xl bg-surface px-4 text-sm"><Play size={16} />{t("mine")}</button>}
        </div>
        {rec === "denied" && <p className="mt-2 text-xs text-bad">{t("micDenied")}</p>}
        {recognizing && <p className="mt-2 text-sm text-ink-2" aria-live="polite">{t("recognizing")}</p>}
        {heard && <p className="mt-2 break-words text-sm text-ink-2" aria-live="polite">{t("heard", { text: heard })}</p>}
        {recognitionFailed && <p className="mt-2 text-sm text-bad" role="status">{t("recognitionFailed")}</p>}
        {heard && pronunciation && (
          <div className="mt-2 rounded-xl bg-surface-2 p-2 text-sm">
            <p className="flex flex-wrap gap-x-2">
              {pronunciation.units.map((unit, index) => (
                <span key={`${index}-${unit.text}`} className={unit.ok ? "text-ok" : "text-bad"}>
                  {unit.text} {unit.ok ? "✓" : "×"}
                </span>
              ))}
            </p>
            <p className="mt-1 font-semibold">{t("pronunciationScore", { score: pronunciation.score })}</p>
          </div>
        )}
      </Card>
      <p className="mt-2 rounded-xl bg-surface-2 p-2 text-xs text-ink-2">{t("scoreGate")}</p>
      <div className="mt-2 flex gap-2">
        <Button variant="soft" disabled={si === 0} onClick={() => changeSentence(si - 1)}>←</Button>
        <Button variant="soft" className="flex-1" disabled={si >= sentences.length - 1} onClick={() => changeSentence(si + 1)}>{t("nextSentence")}</Button>
      </div>
      <div className="mt-6"><PairsPractice /></div>
    </>
  );
}

function PairsPractice({ silent }: { silent?: boolean }) {
  const t = useTranslations("practice");
  const L = useL();
  const { code } = useActive();
  const pairs = MINIMAL_PAIRS[code];
  const [i, setI] = useState(0);
  const [target, setTarget] = useState<"a" | "b">("a");
  const [picked, setPicked] = useState<"a" | "b" | null>(null);
  const p = pairs[i % pairs.length];
  const next = () => { setI(i + 1); setTarget(Math.random() > 0.5 ? "a" : "b"); setPicked(null); };
  return (
    <>
      <p className="text-sm font-semibold">{t("pairs")}</p>
      <p className="text-xs text-ink-3">{silent ? t("pairsSilent") : t("pairsSub")}</p>
      <Card className="mt-3 text-center">
        <Pill tone="sound">{L(p.category)}</Pill>
        {silent ? (
          <p className="mt-3 text-lg">{t("whichMeans", { g: L(target === "a" ? p.ga : p.gb) })}</p>
        ) : (
          <SpeechButton text={target === "a" ? p.a : p.b} lang={code} rate={0.85} label={t("play")} size={28} className="mx-auto mt-3 flex h-16 w-16 items-center justify-center rounded-full bg-sound-soft text-sound-ink" />
        )}
        <div className="mt-4 grid grid-cols-2 gap-2">
          {(["a", "b"] as const).map((k) => (
            <button
              key={k}
              disabled={!!picked}
              onClick={() => setPicked(k)}
              className={clsx("min-h-16 rounded-2xl border-2 text-xl", LANG_FONT[code], picked && k === target ? "border-ok bg-ok-soft" : picked === k ? "border-bad bg-bad-soft" : "border-transparent bg-surface-2")}
            >
              {k === "a" ? p.a : p.b}
              <span className="block text-xs text-ink-3">{L(k === "a" ? p.ga : p.gb)}</span>
            </button>
          ))}
        </div>
        {picked && (
          <p className={clsx("mt-3 flex items-center justify-center gap-1 text-sm font-semibold", picked === target ? "text-ok" : "text-bad")}>
            {picked === target ? <Check size={16} /> : <X size={16} />} {picked === target ? t("right") : t("wrong")}
          </p>
        )}
        {picked && <Button block variant="soft" className="mt-3" onClick={next}>{t("nextPair")}</Button>}
      </Card>
    </>
  );
}
