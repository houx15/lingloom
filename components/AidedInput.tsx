"use client";
import { useRef, useState } from "react";
import { romajiToKana } from "@/lib/core/romaji";
import { useTranslations } from "next-intl";
import clsx from "clsx";
import type { LangCode } from "@/lib/types";
import { ACCENT_KEYS } from "@/lib/core/answer";
import { LANG_FONT } from "@/lib/langStyle";

/** F7 input aids: romaji → kana for Japanese; accent key row for Spanish/French. */
export function AidedInput({ lang, value, onChange, placeholder, rows = 1, onEnter, submitOnEnter = false }: { lang: LangCode; value: string; onChange: (v: string) => void; placeholder?: string; rows?: number; onEnter?: () => void; submitOnEnter?: boolean }) {
  const t = useTranslations("input");
  const [kana, setKana] = useState(true);
  const ref = useRef<HTMLTextAreaElement>(null);
  const insert = (ch: string) => {
    const el = ref.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = value.slice(0, start) + ch + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + ch.length, start + ch.length);
    });
  };
  return (
    <div>
      <textarea
        ref={ref}
        rows={rows}
        value={value}
        placeholder={placeholder}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === "Enter" && onEnter && (rows === 1 || submitOnEnter)) {
            e.preventDefault();
            onEnter();
          }
        }}
        onChange={(e) => onChange(lang === "ja" && kana ? romajiToKana(e.target.value, true) : e.target.value)}
        className={clsx("w-full resize-none rounded-2xl border border-line bg-surface p-3 text-lg outline-none focus:border-ink", LANG_FONT[lang])}
      />
      {lang === "ja" ? (
        <button onClick={() => setKana((k) => !k)} className="mt-1 min-h-9 rounded-xl px-2 text-xs text-ink-2">
          {kana ? t("romajiOn") : t("romajiOff")}
        </button>
      ) : (
        <div className="mt-1 flex flex-wrap gap-1" aria-label={t("accents")}>
          {ACCENT_KEYS[lang].map((k) => (
            <button key={k} onClick={() => insert(k)} className="min-h-10 min-w-10 rounded-xl bg-surface-2 text-base">
              {k}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
