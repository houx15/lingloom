"use client";
import { NextIntlClientProvider } from "next-intl";
import { useEffect, type ReactNode } from "react";
import zh from "@/messages/zh.json";
import en from "@/messages/en.json";
import { useApp } from "@/lib/store";
import { useHydrated } from "@/lib/useHydrated";
import { SyncProvider } from "@/components/SyncProvider";

const MESSAGES = { zh, en };
// Dates are shown in the learner's own time zone; day keys in lib/core/stats already use local time.
const deviceTimeZone = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined;

export function Providers({ children }: { children: ReactNode }) {
  const ui = useApp((s) => s.uiLang);
  const fontScale = useApp((s) => s.fontScale);
  const hydrated = useHydrated();
  useEffect(() => {
    document.documentElement.lang = ui === "zh" ? "zh-CN" : "en";
    document.documentElement.style.fontSize = `${fontScale * 100}%`;
  }, [ui, fontScale]);
  return (
    <NextIntlClientProvider locale={ui} messages={MESSAGES[ui]} timeZone={deviceTimeZone}>
      {hydrated ? <SyncProvider>{children}</SyncProvider> : <Skeleton />}
    </NextIntlClientProvider>
  );
}

function Skeleton() {
  return (
    <div className="mx-auto min-h-dvh max-w-[430px] space-y-4 p-5 pt-14">
      <div className="h-6 w-32 animate-pulse rounded-lg bg-surface-2" />
      <div className="h-40 animate-pulse rounded-card bg-surface-2" />
      <div className="h-24 animate-pulse rounded-card bg-surface-2" />
      <div className="h-24 animate-pulse rounded-card bg-surface-2" />
    </div>
  );
}
