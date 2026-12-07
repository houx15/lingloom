"use client";
import type { L10n } from "./types";
import { useApp } from "./store";

export function useL() {
  const ui = useApp((s) => s.uiLang);
  return (v: L10n | undefined) => (v ? v[ui] : "");
}
