"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Check, Plus, X } from "lucide-react";
import clsx from "clsx";
import { AidedInput } from "@/components/AidedInput";
import { Mascot } from "@/components/Mascot";
import { TopBar } from "@/components/TopBar";
import { Button, Card, Progress } from "@/components/ui";
import { PitchLine } from "@/components/WordSheet";
import { useActive } from "@/lib/hooks";
import { TEXTS, WORDS } from "@/lib/content";
import { useL } from "@/lib/l10n";
import { judgeTyped, type Verdict } from "@/lib/core/answer";
import { SpeechButton } from "@/components/SpeechButton";
import { useApp, type CustomWord } from "@/lib/store";
import type { LangCode, Sentence, Word } from "@/lib/types";
import { LANG_FONT } from "@/lib/langStyle";

type MemoryWord = {
  key: string;
  sourceId?: string;
  lemma: string;
  gloss: string;
  reading?: string;
  pitch?: string;
  mnemonic?: Word["mnemonic"];
  transfer?: Word["transfer"];
  custom?: CustomWord;
};
type QuizQuestion = { type: "meaning" | "listening" | "typing"; word: MemoryWord; options: string[] };

const shuffle = <T,>(items: T[]) => {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};

function sourceSentence(lang: LangCode, word: MemoryWord): Sentence | undefined {
  for (const text of TEXTS[lang]) {
    const sentence = text.sentences.find((entry) => entry.tokens.some((token) => (word.sourceId !== undefined && token.w === word.sourceId) || token.s.includes(word.lemma)));
    if (sentence) return sentence;
  }
  return undefined;
}

export default function WordsPage() {
  const t = useTranslations("wordsMemory");
  const tw = useTranslations("word");
  const router = useRouter();
  const L = useL();
  const app = useApp();
  const set = useApp((s) => s.set);
  const addCustomWord = useApp((s) => s.addCustomWord);
  const updateCustomWord = useApp((s) => s.updateCustomWord);
  const { code, langName } = useActive();
  const [newSurface, setNewSurface] = useState("");
  const [newGloss, setNewGloss] = useState("");
  const [glossDrafts, setGlossDrafts] = useState<Record<string, string>>({});
  const [phase, setPhase] = useState<"overview" | "remember" | "pairs" | "quiz" | "done">("overview");
  const [round, setRound] = useState<MemoryWord[]>([]);
  const [cardIndex, setCardIndex] = useState(0);
  const [leftOrder, setLeftOrder] = useState<number[]>([]);
  const [rightOrder, setRightOrder] = useState<number[]>([]);
  const [paired, setPaired] = useState<number[]>([]);
  const [selectedLeft, setSelectedLeft] = useState<number | null>(null);
  const [selectedRight, setSelectedRight] = useState<number | null>(null);
  const [badPair, setBadPair] = useState<number[] | null>(null);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [quizIndex, setQuizIndex] = useState(0);
  const [quizVerdict, setQuizVerdict] = useState<Verdict | null>(null);
  const [quizInput, setQuizInput] = useState("");
  const [score, setScore] = useState(0);
  const [mnemonicDraft, setMnemonicDraft] = useState("");
  const wordDictionary = WORDS[code];
  const dictionaryPool = useMemo(() => Object.values(wordDictionary)
    .filter((word) => (app.wordStatus[`${code}:${word.id}`] ?? word.status) === "learning")
    .map((word) => ({
      key: `${code}:${word.id}`,
      sourceId: word.id,
      lemma: word.lemma,
      gloss: L(word.gloss),
      reading: word.reading,
      pitch: word.pitch,
      mnemonic: word.mnemonic,
      transfer: word.transfer,
    })), [wordDictionary, app.wordStatus, code, L]);
  const customPool = app.customWords.filter((word) => word.lang === code && word.gloss?.trim()).map((word) => ({
    key: `${code}:custom:${word.id}`,
    lemma: word.s,
    gloss: word.gloss!,
    custom: word,
  }));
  const memoryPool = [...dictionaryPool, ...customPool];
  const pendingCustom = app.customWords.filter((word) => word.lang === code && !word.gloss?.trim());
  const currentWord = round[cardIndex];
  const question = questions[quizIndex];
  const phaseNames = { remember: t("remember"), pairs: t("pairs"), quiz: t("quiz"), done: t("done") };
  const source = currentWord ? sourceSentence(code, currentWord) : undefined;
  const userMnemonicKey = currentWord?.key;
  const userMnemonic = userMnemonicKey ? app.userMnemonics[userMnemonicKey] : undefined;
  const roundProgress = phase === "remember" ? cardIndex / Math.max(round.length * 3, 1) : phase === "pairs" ? 1 / 3 : phase === "quiz" ? 2 / 3 + quizIndex / Math.max(round.length * 3, 1) : phase === "done" ? 1 : 0;
  const where = `${langName} · ${t("where")}${phase !== "overview" ? ` · ${phaseNames[phase]}` : ""}`;

  useEffect(() => {
    if (phase === "overview" && app.wordMemoryActive) set({ wordMemoryActive: false });
  }, [phase, app.wordMemoryActive, set]);

  const makeQuestions = (words: MemoryWord[]) => words.map((word, index) => {
    const type = (["meaning", "listening", "typing"] as const)[index % 3];
    const candidates = type === "meaning"
      ? Object.values(wordDictionary).map((entry) => L(entry.gloss)).concat(words.map((entry) => entry.gloss))
      : Object.values(wordDictionary).map((entry) => entry.lemma).concat(words.map((entry) => entry.lemma));
    const target = type === "meaning" ? word.gloss : word.lemma;
    const options = [...new Set(candidates.filter((item) => item !== target))];
    return { type, word, options: shuffle([target, ...shuffle(options).slice(0, 3)]) };
  });

  const startRound = () => {
    const selected = shuffle(memoryPool).slice(0, 5);
    setRound(selected);
    setCardIndex(0);
    setLeftOrder(shuffle(selected.map((_, index) => index)));
    setRightOrder(shuffle(selected.map((_, index) => index)));
    setPaired([]);
    setSelectedLeft(null);
    setSelectedRight(null);
    setBadPair(null);
    setQuestions(makeQuestions(selected));
    setQuizIndex(0);
    setQuizVerdict(null);
    setQuizInput("");
    setScore(0);
    setMnemonicDraft("");
    setPhase("remember");
    set({ wordMemoryActive: true });
  };

  const exitRound = () => {
    set({ wordMemoryActive: false });
    setPhase("overview");
    router.push("/review");
  };

  const choosePair = (side: "left" | "right", index: number) => {
    if (paired.includes(index)) return;
    const other = side === "left" ? selectedRight : selectedLeft;
    if (side === "left") setSelectedLeft(index);
    else setSelectedRight(index);
    if (other === null) return;
    const li = side === "left" ? index : other;
    const ri = side === "right" ? index : other;
    if (li === ri) {
      setPaired((items) => [...items, li]);
      setSelectedLeft(null);
      setSelectedRight(null);
      setBadPair(null);
    } else {
      setBadPair([li, ri]);
      setSelectedLeft(null);
      setSelectedRight(null);
      window.setTimeout(() => setBadPair(null), 550);
    }
  };

  const judgeQuestion = (answer: string) => {
    if (!question) return;
    const answerMatches = question.type === "typing"
      ? [question.word.lemma, ...(code === "ja" && question.word.reading ? [question.word.reading] : [])].map((value) => judgeTyped(answer, value))
      : answer === (question.type === "meaning" ? question.word.gloss : question.word.lemma) ? ["correct" as const] : ["wrong" as const];
    const verdict = answerMatches.includes("correct") ? "correct" : answerMatches.includes("near") ? "near" : "wrong";
    setQuizVerdict(verdict);
  };

  const nextQuestion = () => {
    if (quizIndex + 1 >= questions.length) {
      setScore((n) => n + (quizVerdict === "correct" ? 1 : 0));
      setPhase("done");
      set({ wordMemoryActive: false });
      return;
    }
    if (quizVerdict === "correct") setScore((n) => n + 1);
    setQuizIndex((n) => n + 1);
    setQuizVerdict(null);
    setQuizInput("");
  };

  if (phase === "overview") {
    return (
      <div className="min-h-dvh">
        <TopBar where={`${langName} · ${t("where")}`} back="/review" />
        <div className="px-5 pb-8">
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="mt-1 text-sm text-ink-2">{t("overviewSub", { n: memoryPool.length })}</p>
          <Card className="mt-4">
            <p className="text-sm font-semibold">{t("preview")}</p>
            <div className="mt-2 divide-y divide-line">
              {memoryPool.slice(0, 6).map((word) => <div key={word.key} className="flex min-h-11 items-center justify-between gap-3 py-2">
                <span className={LANG_FONT[code]}>{word.lemma}</span><span className="text-sm text-ink-2">{word.gloss}</span>
              </div>)}
              {memoryPool.length === 0 && <p className="py-3 text-sm text-ink-3">{t("empty")}</p>}
            </div>
            {memoryPool.length > 0 && <Button block tone="vocab" className="mt-4" onClick={startRound}>{t("start")}</Button>}
          </Card>

          {pendingCustom.length > 0 && <section className="mt-5">
            <h2 className="mb-2 text-base font-semibold">{t("pending")}</h2>
            <div className="space-y-2">
              {pendingCustom.map((word) => <PendingWord key={word.id} word={word} value={glossDrafts[word.id] ?? ""} onChange={(value) => setGlossDrafts((drafts) => ({ ...drafts, [word.id]: value }))} onSave={() => updateCustomWord(word.id, (glossDrafts[word.id] ?? "").trim())} t={t} />)}
            </div>
          </section>}

          <section className="mt-5">
            <h2 className="mb-2 text-base font-semibold">{t("manualAdd")}</h2>
            <Card>
              <label className="block text-sm font-medium" htmlFor="memory-word">{t("wordLabel")}</label>
              <input id="memory-word" value={newSurface} onChange={(event) => setNewSurface(event.target.value)} className={`mt-1 min-h-11 w-full rounded-xl border border-line bg-surface p-3 ${LANG_FONT[code]}`} />
              <label className="mt-3 block text-sm font-medium" htmlFor="memory-gloss">{t("meaningLabel")}</label>
              <input id="memory-gloss" value={newGloss} onChange={(event) => setNewGloss(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-surface p-3" />
              <Button block tone="vocab" className="mt-3" disabled={!newSurface.trim() || !newGloss.trim()} onClick={() => { addCustomWord({ lang: code, s: newSurface.trim(), gloss: newGloss.trim() }); setNewSurface(""); setNewGloss(""); }}><Plus size={17} />{t("add")}</Button>
            </Card>
          </section>
          <Link href="/review" className="mt-4 flex min-h-11 items-center justify-center text-sm text-ink-2">{t("backReview")}</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh">
      <TopBar where={where} close={exitRound} />
      <div className="px-5 pb-8">
        <div className="mb-4"><Progress value={roundProgress} tone="vocab" /></div>
        {phase === "remember" && currentWord && (
          <div>
            <p className="mb-3 text-sm text-ink-3">{t("cardOf", { i: cardIndex + 1, n: round.length })}</p>
            <Card className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h1 className={`text-3xl font-bold ${LANG_FONT[code]}`}>{currentWord.lemma}</h1>
                  {currentWord.reading && <div className="mt-1">{currentWord.pitch ? <PitchLine reading={currentWord.reading} pitch={currentWord.pitch} /> : <span className="text-lg text-ink-2">{currentWord.reading}</span>}</div>}
                </div>
                {!app.silent && <SpeechButton text={currentWord.lemma} lang={code} reading={currentWord.reading} label={tw("listen")} size={20} className="flex h-11 w-11 items-center justify-center rounded-full bg-sound-soft text-sound-ink" />}
              </div>
              <p className="mt-4 text-lg">{currentWord.gloss}</p>
              {(currentWord.mnemonic || userMnemonic) && <div className="mt-4 rounded-2xl bg-vocab-soft p-3 text-sm text-vocab-ink"><p className="text-xs font-semibold">{t("mnemonic")}</p><p className="mt-1">{userMnemonic || L(currentWord.mnemonic)}</p></div>}
              {!currentWord.mnemonic && !userMnemonic && (
                <div className="mt-4 rounded-2xl bg-vocab-soft p-3">
                  <label htmlFor="memory-mnemonic" className="text-xs font-semibold text-vocab-ink">{t("writeMnemonic")}</label>
                  <textarea id="memory-mnemonic" value={mnemonicDraft} onChange={(event) => setMnemonicDraft(event.target.value)} rows={2} className="mt-1 w-full rounded-xl bg-surface p-2 text-sm" />
                  <button disabled={!mnemonicDraft.trim()} onClick={() => { set({ userMnemonics: { ...app.userMnemonics, [userMnemonicKey!]: mnemonicDraft.trim() } }); setMnemonicDraft(""); }} className="mt-1 min-h-11 rounded-xl px-2 text-sm font-semibold text-vocab-ink">{tw("save")}</button>
                </div>
              )}
              {currentWord.transfer && <div className="mt-3 rounded-2xl bg-output-soft p-3 text-sm text-output-ink"><p className="text-xs font-semibold">{tw("transfer")}</p><p className="mt-1">{L(currentWord.transfer)}</p></div>}
              <div className="mt-4 border-t border-line pt-3">
                <p className="text-xs font-semibold text-ink-3">{t("source")}</p>
                {source ? <><p className={`mt-1 text-lg leading-relaxed ${LANG_FONT[code]}`}>{source.tokens.map((token, index) => {
                  const spaced = code !== "ja" && index > 0 && !token.p && !source.tokens[index - 1].join;
                  const matched = !!currentWord.sourceId && token.w === currentWord.sourceId || token.s.includes(currentWord.lemma);
                  return <span key={index}>{spaced ? " " : ""}{matched ? <mark className="rounded bg-grammar-soft text-grammar-ink">{token.s}</mark> : token.s}</span>;
                })}</p><p className="mt-1 text-sm text-ink-2">{L(source.tr)}</p></> : <p className="mt-1 text-sm text-ink-3">{t("sourceNone")}</p>}
              </div>
            </Card>
            <Button block tone="vocab" className="mt-4" onClick={() => {
              if (cardIndex + 1 < round.length) { setCardIndex((i) => i + 1); setMnemonicDraft(""); }
              else { setCardIndex(0); setPhase("pairs"); }
            }}>{t("next")}</Button>
          </div>
        )}

        {phase === "pairs" && (
          <div>
            <h1 className="text-xl font-bold">{t("pairTitle")}</h1>
            <p className="mt-1 text-sm text-ink-2">{t("pairSub", { n: paired.length, total: round.length })}</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {[leftOrder, rightOrder].map((order, side) => <div key={side} className="space-y-2">
                {order.map((index) => {
                  const isPaired = paired.includes(index);
                  const selected = side === 0 ? selectedLeft === index : selectedRight === index;
                  const isBad = !!badPair?.includes(index);
                  return <button key={`${side}-${index}`} disabled={isPaired} onClick={() => choosePair(side === 0 ? "left" : "right", index)} className={clsx("min-h-14 w-full break-words rounded-2xl border px-2 text-sm shadow-card", LANG_FONT[code], isPaired ? "border-ok bg-ok-soft text-ok" : isBad ? "border-bad bg-bad-soft text-bad" : selected ? "border-grammar-ink bg-grammar-soft text-grammar-ink" : "border-transparent bg-surface")}>
                    {side === 0 ? round[index].lemma : round[index].gloss}
                  </button>;
                })}
              </div>)}
            </div>
            {paired.length === round.length && <Button block tone="vocab" className="mt-5" onClick={() => { setPhase("quiz"); setQuizIndex(0); }}>{t("toQuiz")}</Button>}
          </div>
        )}

        {phase === "quiz" && question && (
          <div>
            <p className="mb-3 text-sm text-ink-3">{t("questionOf", { i: quizIndex + 1, n: questions.length })}</p>
            <Card tone="grammar">
              <p className="text-xs font-semibold text-grammar-ink">{t(`type_${question.type}`)}</p>
              <p className="mt-2 text-lg font-semibold">{question.type === "meaning" ? t("askMeaning") : question.type === "listening" ? t("askListening") : t("askTyping")}</p>
              {question.type === "meaning" && <p className={`mt-3 text-2xl ${LANG_FONT[code]}`}>{question.word.lemma}</p>}
              {question.type === "listening" && (app.silent
                ? <p className="mt-3 text-2xl">{question.word.reading ?? question.word.lemma}</p>
                : <SpeechButton text={question.word.lemma} lang={code} reading={question.word.reading} label={t("play")} size={20} className="mt-3 flex h-11 w-11 items-center justify-center rounded-full bg-sound-soft text-sound-ink" />)}
              {question.type === "typing" && <><p className="mt-3 text-2xl">{question.word.gloss}</p><div className="mt-3"><AidedInput lang={code} value={quizInput} onChange={setQuizInput} onEnter={() => judgeQuestion(quizInput)} placeholder={t("typeHere")} /></div></>}
              {question.type !== "typing" && <div className="mt-4 grid grid-cols-2 gap-2">{question.options.map((option) => <button key={option} disabled={!!quizVerdict} onClick={() => judgeQuestion(option)} className={clsx("min-h-12 break-words rounded-2xl border px-2 text-sm", LANG_FONT[code], quizVerdict && option === (question.type === "meaning" ? question.word.gloss : question.word.lemma) ? "border-ok bg-ok-soft text-ok" : "border-line bg-surface")}>{option}</button>)}</div>}
              {question.type === "typing" && !quizVerdict && <Button block tone="grammar" className="mt-3" disabled={!quizInput.trim()} onClick={() => judgeQuestion(quizInput)}>{t("check")}</Button>}
              {quizVerdict && <div role="status" className={clsx("mt-4 flex items-center gap-2 rounded-2xl p-3 text-sm font-semibold", quizVerdict === "correct" ? "bg-ok-soft text-ok" : quizVerdict === "near" ? "bg-near-soft text-near" : "bg-bad-soft text-bad")}>
                {quizVerdict === "wrong" ? <X size={18} /> : <Check size={18} />}{t(quizVerdict)}
              </div>}
            </Card>
            {quizVerdict && <Button block tone="grammar" className="mt-4" onClick={nextQuestion}>{t("next")}</Button>}
          </div>
        )}

        {phase === "done" && (
          <div className="pt-10 text-center">
            <Mascot mood="celebrate" size={96} className="mx-auto" />
            <h1 className="mt-3 text-2xl font-bold">{t("doneTitle")}</h1>
            <p className="mt-2 text-lg">{t("score", { ok: score, total: questions.length })}</p>
            <Button block tone="vocab" className="mt-5" onClick={startRound}>{t("again")}</Button>
            <Button block variant="secondary" className="mt-2" onClick={() => router.push("/review")}>{t("goReview")}</Button>
          </div>
        )}
      </div>
    </div>
  );
}

function PendingWord({ word, value, onChange, onSave, t }: { word: CustomWord; value: string; onChange: (value: string) => void; onSave: () => void; t: (key: string) => string }) {
  return <Card className="flex items-center gap-2">
    <span className="font-medium">{word.s}</span>
    <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={t("meaningLabel")} className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface p-2 text-sm" />
    <button disabled={!value.trim()} onClick={onSave} className="flex h-11 w-11 items-center justify-center rounded-xl bg-vocab-soft text-vocab-ink disabled:opacity-40" aria-label={t("save")}><Check size={17} /></button>
  </Card>;
}
