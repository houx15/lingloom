"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { useApp } from "@/lib/store";
import type { LangCode } from "@/lib/types";
import { LANG_FONT } from "@/lib/langStyle";
import { Button, Sheet } from "./ui";

export function CustomWordSheet({ surface, lang, onClose }: { surface: string | null; lang: LangCode; onClose: () => void }) {
  const t = useTranslations("customWord");
  const addCustomWord = useApp((s) => s.addCustomWord);
  const [gloss, setGloss] = useState("");
  if (!surface) return null;
  return (
    <Sheet open onClose={() => { setGloss(""); onClose(); }}>
      <h3 className={`text-2xl font-bold ${LANG_FONT[lang]}`}>{surface}</h3>
      <p className="mt-2 text-sm text-ink-2">{t("unknown")}</p>
      <label className="mt-4 block text-sm font-medium" htmlFor="custom-word-gloss">{t("meaning")}</label>
      <input id="custom-word-gloss" value={gloss} onChange={(event) => setGloss(event.target.value)} className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-surface p-3 outline-none focus:border-vocab-ink" />
      <Button block tone="vocab" className="mt-4" onClick={() => { addCustomWord({ lang, s: surface, gloss: gloss.trim() || undefined }); setGloss(""); onClose(); }}>{t("add")}</Button>
    </Sheet>
  );
}
