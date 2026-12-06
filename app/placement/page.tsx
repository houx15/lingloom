"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import clsx from "clsx";
import { TopBar } from "@/components/TopBar";
import { Button, Card, Progress } from "@/components/ui";
import { Mascot } from "@/components/Mascot";
import { useApp } from "@/lib/store";
import { LANG_META } from "@/lib/content";
import { THEMES } from "@/lib/content/themes";
import { PLACEMENT, placementStart } from "@/lib/content/placement";
import { useL } from "@/lib/l10n";
import { LANG_FONT } from "@/lib/langStyle";
import type { LangCode } from "@/lib/types";

export default function PlacementPage() {
  return (
    <Suspense>
      <Placement />
    </Suspense>
  );
}

function Placement() {
  const t = useTranslations("placement");
  const router = useRouter();
  const L = useL();
  const app = useApp();
  const lang = ((useSearchParams().get("lang") as LangCode) || app.activeLang) as LangCode;
  const qs = PLACEMENT[lang];
  const [i, setI] = useState(0);
  const [results, setResults] = useState<{ theme: number; ok: boolean }[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const status = placementStart(results);
  const finished = status.stop || i >= qs.length;
  const q = qs[i];

  if (finished) {
    const start = Math.max(1, Math.min(status.start, THEMES[lang].length));
    const th = THEMES[lang][start - 1];
    return (
      <div className="flex min-h-dvh flex-col px-5 pb-8 pt-12 text-center">
        <Mascot mood="celebrate" size={104} className="mx-auto" />
        <h1 className="mt-4 text-2xl font-bold">{t("result", { n: start })}</h1>
        <p className="mt-1 text-ink-2">{L(th.title)}</p>
        <Card className="mt-6 text-left text-sm">
          <p>{t("introSkip")}</p>
          <p className="mt-1">{t("vocabEst", { n: 150 + results.filter((r) => r.ok).length * 40 })}</p>
        </Card>
        <div className="flex-1" />
        <Button block onClick={() => { app.set({ langs: app.langs.map((l) => (l.code === lang ? { ...l, theme: start } : l)) }); router.replace("/learn"); }}>{t("go")}</Button>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar where={`${LANG_META[lang].name[app.uiLang]} · ${t("where")}`} close={() => router.push("/today")} />
      <div className="px-5"><Progress value={i / qs.length} /></div>
      <div className="flex flex-1 flex-col px-5 pb-8 pt-6">
        <p className="text-xs text-ink-3">{t("hint")}</p>
        <p className={clsx("mt-4 text-2xl", LANG_FONT[lang])}>{q.prompt}</p>
        <div className="mt-6 space-y-2">
          {q.options.map((o) => (
            <button key={o} onClick={() => setPicked(o)} className={clsx("min-h-13 w-full rounded-2xl border-2 bg-surface px-4 text-left text-lg", LANG_FONT[lang], picked === o ? "border-ink" : "border-transparent shadow-card")}>
              {o}
            </button>
          ))}
          <button onClick={() => setPicked("?")} className={clsx("min-h-11 w-full rounded-2xl text-sm text-ink-2", picked === "?" && "bg-surface-2")}>{t("dontKnow")}</button>
        </div>
        <div className="flex-1" />
        <Button block disabled={!picked} onClick={() => { setResults([...results, { theme: q.theme, ok: picked === q.answer }]); setPicked(null); setI(i + 1); }}>{t("next")}</Button>
      </div>
    </div>
  );
}
