"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import clsx from "clsx";
import { ArrowRight, BookOpen } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { Button, Card, Chip, Pill } from "@/components/ui";
import { Reader, sentenceText } from "@/components/Reader";
import { WordSheet } from "@/components/WordSheet";
import { CustomWordSheet } from "@/components/CustomWordSheet";
import { useApp, type LibraryEntry } from "@/lib/store";
import { LANG_META } from "@/lib/content";
import { LANG_SOFT } from "@/lib/langStyle";
import type { LangCode, Word } from "@/lib/types";
import { fetchGeneratedText, resolveText, resolveTokenWord } from "@/lib/generate";

const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const SEED: LibraryEntry[] = [
  { id: "s1", textId: "ja-coffee", lang: "ja", topic: "咖啡", date: daysAgo(33), theme: 6, newWords: 6, series: 1 },
  { id: "s2", textId: "ja-cat", lang: "ja", topic: "我的猫", date: daysAgo(30), theme: 6, newWords: 5, series: 1 },
  { id: "s3", textId: "es-coffee", lang: "es", topic: "café", date: daysAgo(21), theme: 7, newWords: 6, series: 1 },
  { id: "s4", textId: "es-cat", lang: "es", topic: "gatos", date: daysAgo(12), theme: 7, newWords: 4, series: 1 },
  { id: "s5", textId: "fr-coffee", lang: "fr", topic: "café", date: daysAgo(9), theme: 7, newWords: 4, series: 1 },
  { id: "s6", textId: "fr-cat", lang: "fr", topic: "mon chat", date: daysAgo(3), theme: 7, newWords: 2, series: 1 },
];

export default function LibraryPage() {
  const t = useTranslations("library");
  const router = useRouter();
  const app = useApp();
  const [lang, setLang] = useState<LangCode | "all">("all");
  const [open, setOpen] = useState<LibraryEntry | null>(null);
  const [word, setWord] = useState<Word | null>(null);
  const [unknown, setUnknown] = useState<string | null>(null);
  const [lookup, setLookup] = useState<{ id: string; status: "loading" | "missing" | "ready" }>({ id: "", status: "loading" });
  const openTextId = open?.textId;
  const items = useMemo(() => [...app.library, ...SEED].filter((e) => lang === "all" || e.lang === lang), [app.library, lang]);
  useEffect(() => {
    if (!openTextId) return;
    if (resolveText(openTextId)) {
      setLookup({ id: openTextId, status: "ready" });
      return;
    }
    let active = true;
    setLookup({ id: openTextId, status: "loading" });
    void fetchGeneratedText(openTextId).then((text) => {
      if (active) setLookup({ id: openTextId, status: text ? "ready" : "missing" });
    });
    return () => { active = false; };
  }, [openTextId, app.generatedTexts]);

  if (open) {
    const text = resolveText(open.textId);
    if (!text) {
      const loading = lookup.id !== open.textId || lookup.status === "loading";
      return (
        <div className="min-h-dvh">
          <TopBar where={`${LANG_META[open.lang].name[app.uiLang]} · ${t("where")} · ${open.topic}`} back={false} close={() => setOpen(null)} />
          <div className="px-5">
            <Card><p className="text-sm text-ink-2">{loading ? "Loading…" : t("missing")}</p></Card>
          </div>
        </div>
      );
    }
    const firstNew = open.newWords;
    const generatedWords = "words" in text ? text.words : {};
    const wordSentence = word
      ? text.sentences.find((sentence) =>
        sentence.tokens.some((token) => token.w === `${open.lang}:${word.sourceWordId ?? word.id}`)
      )
      : undefined;
    const stillUnknown = text.sentences.flatMap((s) => s.tokens).filter((tk, i, arr) => {
      const word = resolveTokenWord(tk, open.lang, generatedWords, app.customWords);
      return word &&
        (app.wordStatus[`${open.lang}:${word.sourceWordId ?? word.id}`] ?? word.status) === "new" &&
        arr.findIndex((candidate) => candidate.w === tk.w) === i;
    }).length;
    const unknownNow = Math.min(stillUnknown, firstNew);
    const total = Math.max(1, text.sentences.flatMap((s) => s.tokens).filter((tk) => !tk.p).length);
    return (
      <div className="min-h-dvh">
        <TopBar where={`${LANG_META[open.lang].name[app.uiLang]} · ${t("where")} · ${open.topic}`} back={false} close={() => setOpen(null)} />
        <div className="px-5 pb-8">
          <Card tone="vocab">
            <p className="text-xs font-semibold text-vocab-ink">{t("compare")}</p>
            <p className="mt-1">{t("compareLine", { a: firstNew, b: unknownNow })}</p>
            <p className="mt-1 text-sm text-ink-2">{t("coverage", { a: Math.round((1 - firstNew / total) * 100), b: Math.round((1 - unknownNow / total) * 100) })}</p>
          </Card>
          <div className="mt-4"><Reader sentences={text.sentences} lang={open.lang} words={generatedWords} onWord={setWord} onUnknown={setUnknown} textKey={text.id} /></div>
          <Button block variant="secondary" className="mt-4" onClick={() => router.push("/learn")}>{t("continue")} <ArrowRight size={16} /></Button>
        </div>
        <WordSheet
          word={word}
          lang={open.lang}
          onClose={() => setWord(null)}
          sourceSentence={wordSentence ? sentenceText(wordSentence, open.lang) : undefined}
        />
        <CustomWordSheet key={unknown ?? "unknown-word"} surface={unknown} lang={open.lang} onClose={() => setUnknown(null)} />
      </div>
    );
  }

  return (
    <div>
      <TopBar where={t("where")} back="/me" />
      <div className="px-5">
        <div className="mb-3 flex gap-2 overflow-x-auto">
          <Chip active={lang === "all"} onClick={() => setLang("all")}>{t("all")}</Chip>
          {(["ja", "es", "fr"] as const).map((l) => <Chip key={l} active={lang === l} onClick={() => setLang(l)}>{LANG_META[l].name[app.uiLang]}</Chip>)}
        </div>
        <div className="space-y-2">
          {items.map((e) => (
            <Card key={e.id} className="flex items-center gap-3" onClick={() => setOpen(e)}>
              <span className={clsx("flex h-10 w-10 items-center justify-center rounded-2xl font-bold", LANG_SOFT[e.lang])}>{LANG_META[e.lang].flagText}</span>
              <div className="flex-1">
                <p className="font-medium">{e.topic} {e.series && e.series > 1 && <Pill>{t("part", { n: e.series })}</Pill>}</p>
                <p className="text-xs text-ink-3">{e.date} · {t("theme", { n: e.theme })} · {t("newW", { n: e.newWords })}</p>
              </div>
              <BookOpen size={16} className="text-ink-3" />
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
