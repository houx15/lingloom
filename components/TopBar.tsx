"use client";
import { ChevronLeft, X } from "lucide-react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";

/** §11.5 rule 2 & 3 — every screen says where you are; back is always available. */
export function TopBar({ where, back, close, right }: { where: string; back?: string | boolean; close?: () => void; right?: ReactNode }) {
  const router = useRouter();
  const t = useTranslations("common");
  return (
    <header className="sticky top-0 z-30 flex min-h-14 items-center gap-1 bg-bg/95 px-2 backdrop-blur">
      {back !== undefined && back !== false && (
        <button
          aria-label={t("back")}
          onClick={() => (typeof back === "string" ? router.push(back) : router.back())}
          className="flex h-11 w-11 items-center justify-center rounded-full text-ink-2"
        >
          <ChevronLeft size={24} />
        </button>
      )}
      {close && (
        <button aria-label={t("pauseExit")} onClick={close} className="flex h-11 w-11 items-center justify-center rounded-full text-ink-2">
          <X size={22} />
        </button>
      )}
      <p className="flex-1 truncate px-2 text-[13px] font-medium text-ink-2">{where}</p>
      {right}
    </header>
  );
}
