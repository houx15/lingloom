"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import clsx from "clsx";
import { Check } from "lucide-react";
import { Button, Segmented } from "@/components/ui";
import { Mascot } from "@/components/Mascot";
import { defaultLang, useApp } from "@/lib/store";
import { LANG_META } from "@/lib/content";
import { LANG_SOFT } from "@/lib/langStyle";
import type { LangCode, Mode } from "@/lib/types";
import type { Anchor } from "@/lib/core/sizing";
import { supabase } from "@/lib/supabase";
import Link from "next/link";

const LANGS: LangCode[] = ["ja", "es", "fr"];
const STEPS = 5;

export default function Onboarding() {
  const t = useTranslations("onboarding");
  const tc = useTranslations("common");
  const app = useApp();
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState<Partial<Record<LangCode, Mode>>>({ ja: "main" });
  const [level, setLevel] = useState<Partial<Record<LangCode, "zero" | "placement" | "start">>>({});

  const next = () => setStep((s) => Math.min(STEPS - 1, s + 1));
  const codes = (Object.keys(picked) as LangCode[]).filter((c) => picked[c]);

  const finish = (dest: "intro" | "learn" | "today") => {
    const list = (codes.length ? codes : (["ja"] as LangCode[])).map((c) => defaultLang(c, picked[c] ?? "main"));
    app.set({ langs: list, activeLang: list[0].code, onboarded: true });
    router.replace(dest === "intro" ? "/intro" : dest === "learn" ? "/learn" : "/today");
  };

  const firstMain = codes.find((c) => picked[c] === "main") ?? codes[0] ?? "ja";
  const isZero = (level[firstMain] ?? "zero") === "zero";

  return (
    <div className="flex min-h-dvh flex-col px-5 pb-8 pt-4">
      <div className="flex items-center gap-3">
        <div className="flex flex-1 gap-1.5">
          {Array.from({ length: STEPS }).map((_, i) => (
            <span key={i} className={clsx("h-1.5 flex-1 rounded-full transition", i <= step ? "bg-ink" : "bg-line")} />
          ))}
        </div>
        <button className="min-h-11 px-2 text-sm text-ink-2" onClick={() => step === STEPS - 1 ? finish("today") : next()}>
          {tc("skip")}
        </button>
      </div>

      <div key={step} className="flex flex-1 animate-rise flex-col pt-8">
        {step === 0 && (
          <>
            <Mascot mood="happy" size={104} />
            <h1 className="mt-4 text-2xl font-bold leading-snug">{t("welcome")}</h1>
            <p className="mt-2 text-ink-2">{t("welcomeSub")}</p>
            <p className="mb-2 mt-8 text-sm font-medium text-ink-2">{t("uiLang")}</p>
            <Segmented value={app.uiLang} onChange={(v) => app.set({ uiLang: v })} options={[{ value: "zh", label: "中文" }, { value: "en", label: "English" }]} />
          </>
        )}

        {step === 1 && (
          <>
            <h1 className="text-2xl font-bold">{t("pickLangs")}</h1>
            <p className="mt-2 text-ink-2">{t("pickLangsSub")}</p>
            <div className="mt-6 space-y-3">
              {LANGS.map((c) => {
                const on = !!picked[c];
                return (
                  <div key={c} className={clsx("rounded-card border-2 bg-surface p-4 transition", on ? "border-ink" : "border-transparent shadow-card")}>
                    <button className="flex w-full items-center gap-3 text-left" onClick={() => setPicked((p) => ({ ...p, [c]: on ? undefined : "main" }))}>
                      <span className={clsx("flex h-11 w-11 items-center justify-center rounded-2xl text-lg font-bold", LANG_SOFT[c])}>{LANG_META[c].flagText}</span>
                      <span className="flex-1">
                        <span className="block font-semibold">{LANG_META[c].name[app.uiLang]}</span>
                        <span className="text-sm text-ink-3">{LANG_META[c].native} · {LANG_META[c].framework}</span>
                      </span>
                      <span className={clsx("flex h-7 w-7 items-center justify-center rounded-full border-2", on ? "border-ink bg-ink text-surface" : "border-line")}>{on && <Check size={16} />}</span>
                    </button>
                    {on && (
                      <div className="mt-3">
                        <Segmented value={picked[c]!} onChange={(v) => setPicked((p) => ({ ...p, [c]: v }))} options={[{ value: "main", label: t("modeMain") }, { value: "light", label: t("modeLight") }]} />
                        <p className="mt-2 text-xs text-ink-3">{picked[c] === "main" ? t("modeMainDesc") : t("modeLightDesc")}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h1 className="text-2xl font-bold">{t("level")}</h1>
            <p className="mt-2 text-ink-2">{t("levelSub")}</p>
            <div className="mt-6 space-y-5">
              {(codes.length ? codes : (["ja"] as LangCode[])).filter((c) => (picked[c] ?? "main") === "main").map((c) => (
                <div key={c}>
                  <p className="mb-2 font-semibold">{LANG_META[c].name[app.uiLang]}</p>
                  <div className="grid gap-2">
                    {(["zero", "placement", "start"] as const).map((v) => (
                      <button
                        key={v}
                        onClick={() => setLevel((l) => ({ ...l, [c]: v }))}
                        className={clsx("min-h-13 rounded-2xl border-2 bg-surface px-4 py-3 text-left transition", (level[c] ?? "zero") === v ? "border-ink" : "border-transparent shadow-card")}
                      >
                        <span className="block font-medium">{t(`lv_${v}`)}</span>
                        <span className="text-xs text-ink-3">{t(`lv_${v}_desc`)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <h1 className="text-2xl font-bold">{t("anchor")}</h1>
            <p className="mt-2 text-ink-2">{t("anchorSub")}</p>
            <div className="mt-6">
              <Segmented<Anchor> value={app.anchor} onChange={(v) => app.set({ anchor: v })} options={[5, 10, 15].map((m) => ({ value: m as Anchor, label: tc("minutes", { n: m }) }))} />
              <p className="mt-2 text-xs text-ink-3">{t("anchorNote")}</p>
            </div>
            <p className="mb-2 mt-8 text-sm font-medium text-ink-2">{t("perDay")}</p>
            <Segmented value={app.sessionsPerDay} onChange={(v) => app.set({ sessionsPerDay: v })} options={[1, 2, 3].map((n) => ({ value: n, label: t("perDayN", { n }) }))} />
          </>
        )}

        {step === 4 && (
          <>
            <Mascot mood="encourage" size={104} />
            <h1 className="mt-4 text-2xl font-bold">{t("ready")}</h1>
            <p className="mt-2 text-ink-2">{isZero ? t("readyZero") : t("readyTopic")}</p>
          </>
        )}
      </div>

      {step < STEPS - 1 ? (
        <Button block onClick={next} disabled={step === 1 && codes.length === 0}>
          {tc("next")}
        </Button>
      ) : (
        <div className="space-y-2">
          {level[firstMain] === "placement" ? (
            <Button block onClick={() => { finish("today"); router.replace(`/placement?lang=${firstMain}`); }}>{t("startPlacement")}</Button>
          ) : (
            <Button block onClick={() => finish(isZero ? "intro" : "learn")}>{isZero ? t("startIntro") : t("startFirst")}</Button>
          )}
          <Button block variant="ghost" onClick={() => finish("today")}>{t("goHome")}</Button>
          {supabase && <Link href="/login" className="flex min-h-11 items-center justify-center text-sm text-ink-2">{t("loginSync")}</Link>}
        </div>
      )}
    </div>
  );
}
