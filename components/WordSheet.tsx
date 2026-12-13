"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { BookmarkPlus, BookmarkCheck, Sparkles, ThumbsDown, ThumbsUp, Volume2 } from "lucide-react";
import clsx from "clsx";
import { Pill, Sheet } from "./ui";
import type { LangCode, Word, WordStatus } from "@/lib/types";
import { useApp } from "@/lib/store";
import { generatedWordToCustomWord } from "@/lib/generate";
import { useL } from "@/lib/l10n";
import { speak } from "@/lib/speech";
import { LANG_FONT } from "@/lib/langStyle";

const SMALL = new Set(["ゃ", "ゅ", "ょ", "ぁ", "ぃ", "ぅ", "ぇ", "ぉ"]);
export function morae(kana: string): string[] {
  const out: string[] = [];
  for (const ch of kana) {
    if (SMALL.has(ch) && out.length) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

/** High/low pattern for Tokyo pitch accent number n. */
export function pitchPattern(count: number, n: number): boolean[] {
  return Array.from({ length: count }, (_, i) => {
    if (n === 0) return i > 0;
    if (n === 1) return i === 0;
    return i > 0 && i < n;
  });
}

export function PitchLine({ reading, pitch }: { reading: string; pitch: string }) {
  const m = morae(reading);
  const hi = pitchPattern(m.length, Number(pitch));
  return (
    <span className="inline-flex font-jp text-lg" aria-label={`pitch ${pitch}`}>
      {m.map((x, i) => (
        <span
          key={i}
          className={clsx("px-[1px] pt-1", hi[i] && "border-t-2 border-sound-ink", hi[i] && i + 1 < m.length && !hi[i + 1] && "border-r-2", !hi[i] && i > 0 && hi[i - 1] && "")}
        >
          {x}
        </span>
      ))}
    </span>
  );
}

export function useWordStatus(lang: LangCode, w: Word) {
  return useApp((s) => s.wordStatus[`${lang}:${w.sourceWordId ?? w.id}`] ?? w.status);
}

export function WordSheet({ word, lang, onClose, sourceSentence }: { word: Word | null; lang: LangCode; onClose: () => void; sourceSentence?: string }) {
  const t = useTranslations("word");
  const L = useL();
  const feedback = useApp((s) => s.feedback);
  const rate = useApp((s) => s.rate);
  const userMn = useApp((s) => s.userMnemonics);
  const set = useApp((s) => s.set);
  const setWordStatus = useApp((s) => s.setWordStatus);
  const uiLang = useApp((s) => s.uiLang);
  const customWords = useApp((s) => s.customWords);
  const upsertGeneratedWord = useApp((s) => s.upsertGeneratedWord);
  const silent = useApp((s) => s.silent);
  const [draft, setDraft] = useState<string | null>(null);
  const statusMap = useApp((s) => s.wordStatus);
  const wordId = word?.sourceWordId ?? word?.id;
  const statusKey = wordId ? `${lang}:${wordId}` : null;
  const currentStatus = word && wordId ? statusMap[`${lang}:${wordId}`] ?? word.status : null;
  const [statusAtOpen, setStatusAtOpen] = useState<{ key: string; status: WordStatus } | null>(null);
  useEffect(() => {
    if (!statusKey || !currentStatus) {
      setStatusAtOpen(null);
    } else {
      setStatusAtOpen((current) => current?.key === statusKey ? current : { key: statusKey, status: currentStatus });
    }
  }, [statusKey, currentStatus]);
  if (!word) return null;
  const status = currentStatus ?? word.status;
  const originalStatus = statusAtOpen?.key === statusKey ? statusAtOpen.status : status;
  const key = `mn:${lang}:${word.id}`;
  const own = userMn[`${lang}:${word.id}`];
  return (
    <Sheet open onClose={onClose}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className={clsx("text-3xl font-bold", LANG_FONT[lang])}>
            {word.gender && <span className="mr-2 text-base font-medium text-ink-3">{word.gender === "m" ? (lang === "fr" ? "le" : "el") : lang === "fr" ? "la" : "la"}</span>}
            {word.lemma}
          </p>
          {word.reading && word.reading !== word.lemma && (
            <div className="mt-1">{word.pitch ? <PitchLine reading={word.reading} pitch={word.pitch} /> : <span className="font-jp text-lg text-ink-2">{word.reading}</span>}</div>
          )}
        </div>
        {!silent && (
          <button aria-label={t("listen")} onClick={() => speak(word.lemma, lang)} className="flex h-12 w-12 items-center justify-center rounded-full bg-sound-soft text-sound-ink">
            <Volume2 size={22} />
          </button>
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <Pill>{L(word.pos)}</Pill>
        {word.gender && <Pill className={word.gender === "m" ? "gender-m" : "gender-f"}>{t(word.gender === "m" ? "masc" : "fem")}</Pill>}
        <Pill tone={status === "new" ? "output" : status === "learning" ? "sound" : "vocab"}>{t(`st_${status}`)}</Pill>
      </div>
      <p className="mt-4 text-lg">{L(word.gloss)}</p>
      <button
        onClick={() => {
          const nextStatus = status === "learning"
            ? (originalStatus === "learning" ? "new" : originalStatus)
            : "learning";
          if (nextStatus !== "new" && sourceSentence) {
            const customWord = generatedWordToCustomWord(
              word,
              lang,
              uiLang,
              sourceSentence,
              customWords,
            );
            if (customWord) upsertGeneratedWord(customWord);
          }
          setWordStatus(lang, wordId!, nextStatus);
        }}
        className={clsx("mt-3 flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold", status === "learning" ? "bg-vocab-soft text-vocab-ink" : "bg-surface-2 text-ink-2")}
      >
        {status === "learning" ? <BookmarkCheck size={17} /> : <BookmarkPlus size={17} />}
        {status === "learning" ? t("collected") : t("collect")}
      </button>

      {word.transfer && (
        <div className="mt-4 rounded-2xl bg-output-soft p-3 text-sm text-output-ink">
          <p className="mb-0.5 text-xs font-semibold">{t("transfer")}</p>
          {L(word.transfer)}
        </div>
      )}

      {(word.mnemonic || own || draft) && (
        <div className="mt-3 rounded-2xl bg-vocab-soft p-3 text-sm text-vocab-ink">
          <p className="mb-0.5 text-xs font-semibold">{t("mnemonic")}</p>
          <p>{own ?? draft ?? L(word.mnemonic)}</p>
          {draft && !own && (
            <div className="mt-2 flex gap-2">
              <button className="min-h-9 rounded-xl bg-surface px-3 text-xs font-semibold" onClick={() => set({ userMnemonics: { ...userMn, [`${lang}:${word.id}`]: draft } })}>{t("save")}</button>
              <button className="min-h-9 px-2 text-xs" onClick={() => setDraft(null)}>{t("discard")}</button>
            </div>
          )}
          {!draft && (
            <div className="mt-2 flex gap-1">
              <button aria-label="up" onClick={() => rate(key, "up")} className={clsx("flex h-9 w-9 items-center justify-center rounded-full", feedback[key] === "up" && "bg-surface")}><ThumbsUp size={15} /></button>
              <button aria-label="down" onClick={() => rate(key, "down")} className={clsx("flex h-9 w-9 items-center justify-center rounded-full", feedback[key] === "down" && "bg-surface")}><ThumbsDown size={15} /></button>
            </div>
          )}
        </div>
      )}
      {!word.mnemonic && !own && !draft && (
        <button
          onClick={() => setDraft(L({ zh: `想象一个画面：把“${word.lemma}”和“${word.gloss.zh}”放在一起（AI 草稿，可以修改）`, en: `Picture a scene linking "${word.lemma}" and "${word.gloss.en}" (AI draft — edit it)` }))}
          className="mt-4 flex min-h-11 items-center gap-2 rounded-2xl border border-dashed border-line px-4 text-sm text-ink-2"
        >
          <Sparkles size={16} /> {t("makeMnemonic")}
        </button>
      )}
    </Sheet>
  );
}
