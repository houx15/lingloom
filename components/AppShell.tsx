"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { BookOpen, Home, Map, RotateCcw, User } from "lucide-react";
import clsx from "clsx";
import { useEffect, type ReactNode } from "react";
import { useApp } from "@/lib/store";

const TABS = [
  { href: "/today", key: "today", icon: Home },
  { href: "/learn", key: "learn", icon: BookOpen },
  { href: "/review", key: "review", icon: RotateCcw },
  { href: "/journey", key: "journey", icon: Map },
  { href: "/me", key: "me", icon: User },
] as const;

const FULLSCREEN = ["/onboarding", "/session", "/review/run", "/practice", "/intro", "/placement", "/conversation", "/login", "/auth/callback"];

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname().replace(/\/$/, "") || "/";
  const t = useTranslations("nav");
  const onboarded = useApp((s) => s.onboarded);
  const wordMemoryActive = useApp((s) => s.wordMemoryActive);
  const router = useRouter();
  const full = FULLSCREEN.some((p) => path.startsWith(p)) || (path === "/words" && wordMemoryActive);
  useEffect(() => {
    if (!onboarded && !path.startsWith("/onboarding") && !path.startsWith("/admin") && !path.startsWith("/login") && !path.startsWith("/auth/callback")) router.replace("/onboarding");
  }, [onboarded, path, router]);
  return (
    <div className="mx-auto min-h-dvh max-w-[430px] bg-bg">
      <main className={clsx(!full && "pb-28")}>{children}</main>
      {!full && (
        <nav className="fixed bottom-0 left-1/2 z-40 w-full max-w-[430px] -translate-x-1/2 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
          <ul className="grid grid-cols-5">
            {TABS.map(({ href, key, icon: Icon }) => {
              const active = path.startsWith(href);
              return (
                <li key={key}>
                  <Link href={href} className={clsx("flex min-h-16 flex-col items-center justify-center gap-1 text-[11px]", active ? "text-ink" : "text-ink-3")}>
                    <Icon size={22} strokeWidth={active ? 2.4 : 1.8} />
                    <span className={clsx(active && "font-semibold")}>{t(key)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </div>
  );
}
