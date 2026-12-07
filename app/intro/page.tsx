"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import clsx from "clsx";
import { Check, Volume2, X } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { Button, Card, Pill, Progress, Segmented, Sheet } from "@/components/ui";
import { Mascot } from "@/components/Mascot";
import { useApp } from "@/lib/store";
import { useActive } from "@/lib/hooks";
import { INTRO } from "@/lib/content/intro";
import { useL } from "@/lib/l10n";
import { speak } from "@/lib/speech";
import { LANG_FONT, LANG_VAR } from "@/lib/langStyle";
import type { IntroItem } from "@/lib/types";

export default function Intro() {
  const t = useTranslations("intro");
  const router = useRouter();
  const L = useL();
  const app = useApp();
  const { code, langName } = useActive();
  const items = INTRO[code];
  const [mode, setMode] = useState<"learn" | "quiz">("learn");
  const [sel, setSel] = useState<IntroItem | null>(null);
  const groups = useMemo(() => {
    const m = new Map<string, IntroItem[]>();
    items.forEach((it) => m.set(L(it.group), [...(m.get(L(it.group)) ?? []), it]));
    return [...m.entries()];
  }, [items, L]);

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar where={`${langName} · ${t("where")}`} close={() => router.push("/today")} />
      <div className="px-5">
        <h1 className="text-2xl font-bold">{t(`title_${code}`)}</h1>
        <p className="mt-1 text-sm text-ink-2">{t("sub")}</p>
        <div className="mt-3"><Segmented value={mode} onChange={setMode} options={[{ value: "learn", label: t("learn") }, { value: "quiz", label: t("quiz") }]} /></div>
      </div>
      <div className="flex-1 px-5 pb-8 pt-4">
        {mode === "learn" ? (
          groups.map(([g, list]) => (
            <div key={g} className="mb-5">
              <p className="mb-2 text-xs font-semibold text-ink-3">{g}</p>
              <div className={clsx("grid gap-2", code === "ja" ? "grid-cols-5" : "grid-cols-1")}>
                {list.map((it) =>
                  code === "ja" ? (
                    <button key={it.id} onClick={() => setSel(it)} className="flex aspect-square flex-col items-center justify-center rounded-2xl bg-surface shadow-card">
                      <span className="font-jp text-2xl">{it.glyph}</span>
                      <span className="text-[10px] text-ink-3">{it.reading}</span>
                    </button>
                  ) : (
                    <Card key={it.id} onClick={() => setSel(it)} className="flex items-center gap-3">
                      <span className="min-w-16 text-xl font-bold">{it.glyph}</span>
                      <span className="flex-1 text-sm text-ink-2">{L(it.mnemonic)}</span>
                    </Card>
                  ),
                )}
              </div>
            </div>
          ))
        ) : (
          <Quiz items={items} />
        )}
      </div>
      <Sheet open={!!sel} onClose={() => setSel(null)}>
        {sel && (
          <div className="text-center">
            <p className={clsx("text-7xl", LANG_FONT[code])}>{sel.glyph}</p>
            <p className="mt-2 text-lg text-ink-2">{sel.reading}</p>
            {!app.silent && (
              <button onClick={() => speak(code === "ja" ? sel.glyph : sel.glyph.split(" ")[0], code)} className="mx-auto mt-3 flex h-12 w-12 items-center justify-center rounded-full bg-sound-soft text-sound-ink" aria-label="play">
                <Volume2 size={22} />
              </button>
            )}
            <Card tone="vocab" className="mt-4 text-left">
              <p className="text-xs font-semibold text-vocab-ink">{t("mnemonic")}</p>
              <p className="mt-1">{L(sel.mnemonic)}</p>
            </Card>
            {code === "ja" && <p className="mt-3 text-xs text-ink-3">{t("strokeNote")}</p>}
          </div>
        )}
      </Sheet>
    </div>
  );
}

function Quiz({ items }: { items: IntroItem[] }) {
  const t = useTranslations("intro");
  const { code } = useActive();
  const router = useRouter();
  const app = useApp();
  const pool = useMemo(() => [...items].sort(() => Math.random() - 0.5).slice(0, 6), [items]);
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const q = pool[i];
  const opts = useMemo(() => {
    if (!q) return [];
    const others = items.filter((x) => x.id !== q.id).sort(() => Math.random() - 0.5).slice(0, 3);
    return [...others, q].sort(() => Math.random() - 0.5);
  }, [q, items]);
  if (!q) {
    return (
      <div className="flex flex-col items-center pt-6 text-center">
        <Mascot mood="celebrate" size={96} accent={LANG_VAR[code]} />
        <p className="mt-3 text-xl font-bold">{t("quizDone", { n: score, total: pool.length })}</p>
        <Button block className="mt-6" onClick={() => { app.markDone("A", 5, code); router.push("/today"); }}>{t("finish")}</Button>
      </div>
    );
  }
  const ja = code === "ja";
  return (
    <div>
      <Progress value={i / pool.length} />
      <p className="mt-4 text-center text-xs text-ink-3">{ja ? t("qKana") : t("qRule")}</p>
      <p className={clsx("mt-2 text-center", ja ? "font-jp text-7xl" : "text-4xl font-bold")}>{q.glyph}</p>
      <div className="mt-6 grid grid-cols-2 gap-2">
        {opts.map((o) => {
          const right = o.id === q.id;
          return (
            <button
              key={o.id}
              disabled={!!picked}
              onClick={() => { setPicked(o.id); if (right) setScore(score + 1); }}
              className={clsx("min-h-14 rounded-2xl border-2 px-2 text-sm", picked && right ? "border-ok bg-ok-soft" : picked === o.id ? "border-bad bg-bad-soft" : "border-transparent bg-surface shadow-card", ja && "text-xl")}
            >
              {ja ? o.reading : o.reading === "—" ? t("silentLetter") : o.reading}
            </button>
          );
        })}
      </div>
      {picked && (
        <div className="mt-3 animate-pop">
          <p className={clsx("flex items-center gap-1 text-sm font-semibold", picked === q.id ? "text-ok" : "text-bad")}>{picked === q.id ? <Check size={16} /> : <X size={16} />}{picked === q.id ? t("right") : t("wrong")}</p>
          <Pill tone="vocab" className="mt-2">{q.mnemonic[app.uiLang]}</Pill>
          <Button block className="mt-4" onClick={() => { setI(i + 1); setPicked(null); }}>{t("next")}</Button>
        </div>
      )}
    </div>
  );
}
