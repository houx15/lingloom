"use client";
import { useState } from "react";
import { Volume2 } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Breakdown as BreakdownData, LangCode, Sentence } from "@/lib/types";
import { useL } from "@/lib/l10n";
import { LANG_FONT } from "@/lib/langStyle";
import { speak } from "@/lib/speech";
import { useApp } from "@/lib/store";
import { sentenceText } from "./Reader";
import { Chip, Card } from "./ui";

const ROLE_STYLE: Record<string, string> = {
  particle: "bg-grammar-soft text-grammar-ink",
  verb: "bg-output-soft text-output-ink",
  object: "bg-vocab-soft text-vocab-ink",
  place: "bg-sound-soft text-sound-ink",
  direction: "bg-sound-soft text-sound-ink",
  topic: "bg-surface-2 text-ink-2",
  time: "bg-surface-2 text-ink-2",
  modifier: "bg-surface-2 text-ink-2",
  predicate: "bg-surface-2 text-ink-2",
};

export function Breakdown({ items, sentences, lang }: { items: BreakdownData[]; sentences: Sentence[]; lang: LangCode }) {
  const t = useTranslations("breakdown");
  const L = useL();
  const silent = useApp((s) => s.silent);
  const [selectedItem, setSelectedItem] = useState(0);
  const [selectedPart, setSelectedPart] = useState(0);
  const [visibleSteps, setVisibleSteps] = useState(1);
  const item = items[selectedItem];
  if (!item) return null;
  const sentence = sentences[item.sentenceIdx];
  const part = item.parts[selectedPart] ?? item.parts[0];

  return (
    <section className="mt-4">
      <h3 className="mb-2 text-base font-semibold">{t("title")}</h3>
      <div className="mb-2 flex flex-wrap gap-2">
        {items.map((entry, i) => <Chip key={entry.sentenceIdx} active={i === selectedItem} onClick={() => { setSelectedItem(i); setSelectedPart(0); setVisibleSteps(1); }}>{t("exampleN", { n: i + 1 })}</Chip>)}
      </div>
      {sentence && (
        <div className="mb-3 rounded-2xl bg-surface p-3">
          <p className={`text-lg leading-relaxed ${LANG_FONT[lang]}`}>{sentenceText(sentence, lang)}</p>
          <p className="mt-1 text-sm text-ink-2">{L(sentence.tr)}</p>
        </div>
      )}
      <div className="flex flex-wrap items-stretch gap-2">
        {item.parts.map((entry, i) => (
          <button key={`${entry.s}-${i}`} onClick={() => setSelectedPart(i)} className={`min-h-20 rounded-2xl px-3 py-2 text-left ${ROLE_STYLE[entry.role]} ${selectedPart === i ? "ring-2 ring-ink/30" : ""}`}>
            <span className="block text-[10px] leading-tight">{L(entry.label)}</span>
            <span className={`mt-1 block text-xl font-semibold ${LANG_FONT[lang]}`}>{entry.s}</span>
            {entry.reading && <span className="block text-xs opacity-75">{entry.reading}</span>}
          </button>
        ))}
      </div>
      {part && <Card className="mt-2 bg-surface-2">
        <p className="text-sm font-semibold">{L(part.label)}</p>
        <p className="mt-1 text-sm text-ink-2">{L(part.note)}</p>
      </Card>}

      <Card tone="grammar" className="mt-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold">{t("steps")}</p>
          <button onClick={() => setVisibleSteps(item.steps.length)} className="min-h-11 px-2 text-xs text-grammar-ink">{t("expand")}</button>
        </div>
        <ol className="mt-2 space-y-2">
          {item.steps.slice(0, visibleSteps).map((step, i) => <li key={i} className="flex gap-2 text-sm"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-grammar-ink text-xs font-semibold text-surface">{i + 1}</span><span>{L(step)}</span></li>)}
        </ol>
        {visibleSteps < item.steps.length && <button onClick={() => setVisibleSteps((n) => Math.min(n + 1, item.steps.length))} className="mt-2 min-h-11 text-sm font-semibold text-grammar-ink">{t("next")}</button>}
      </Card>
      <Card tone="grammar" className="mt-2">
        <p className="text-xs font-semibold text-grammar-ink">{t("pattern")}</p>
        <p className={`mt-1 text-sm ${LANG_FONT[lang]}`}>{L(item.pattern)}</p>
      </Card>

      <h4 className="mb-2 mt-4 text-sm font-semibold">{t("similar")}</h4>
      <div className="space-y-2">
        {item.examples.map((example, i) => {
          const start = example.s.indexOf(example.hi);
          return <Card key={`${example.s}-${i}`} className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className={`text-lg ${LANG_FONT[lang]}`}>{start < 0 ? example.s : <>{example.s.slice(0, start)}<span className="rounded bg-grammar-soft font-semibold text-grammar-ink">{example.hi}</span>{example.s.slice(start + example.hi.length)}</>}</p>
              <p className="mt-1 text-sm text-ink-2">{L(example.tr)}</p>
            </div>
            {!silent && <button aria-label={t("speak")} onClick={() => speak(example.s, lang)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sound-soft text-sound-ink"><Volume2 size={18} /></button>}
          </Card>;
        })}
      </div>
    </section>
  );
}
