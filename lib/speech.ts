"use client";
import type { LangCode } from "./types";

const VOICE_LANG: Record<LangCode, string> = { ja: "ja-JP", es: "es-MX", fr: "fr-FR" };

/** Prototype TTS via the browser's speech synthesis (the product will use cloud neural voices). */
export function speak(text: string, lang: LangCode, rate = 1, onEnd?: () => void): boolean {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    onEnd?.();
    return false;
  }
  const u = new SpeechSynthesisUtterance(text);
  u.lang = VOICE_LANG[lang];
  u.rate = rate;
  const v = window.speechSynthesis.getVoices().find((x) => x.lang.startsWith(VOICE_LANG[lang].slice(0, 2)));
  if (v) u.voice = v;
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  window.speechSynthesis.speak(u);
  return true;
}

export function stopSpeaking() {
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}
