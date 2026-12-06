"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Card } from "@/components/ui";
import { Mascot } from "@/components/Mascot";
import { useApp } from "@/lib/store";
import { supabase } from "@/lib/supabase";

export default function AuthCallback() {
  const t = useTranslations("auth");
  const router = useRouter();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!supabase) {
      router.replace("/today");
      return;
    }
    const code = new URLSearchParams(window.location.search).get("code");
    if (!code) {
      setFailed(true);
      return;
    }
    let active = true;
    void (async () => {
      try {
        const { data, error } = await supabase.auth.exchangeCodeForSession(code);
        if (!active) return;
        if (error || !data.session) {
          setFailed(true);
          return;
        }
        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select("onboarded")
          .eq("user_id", data.session.user.id)
          .maybeSingle();
        if (!active) return;
        if (profileError) {
          setFailed(true);
          return;
        }
        router.replace(useApp.getState().onboarded || profile?.onboarded ? "/today" : "/onboarding");
      } catch {
        if (active) setFailed(true);
      }
    })();
    return () => { active = false; };
  }, [router]);

  if (!supabase) return null;

  return (
    <div className="flex min-h-dvh flex-col px-5 pt-10">
      <Mascot mood={failed ? "encourage" : "thinking"} size={96} />
      <Card className="mt-4">
        {failed ? (
          <>
            <p role="alert" className="text-sm">{t("callbackError")}</p>
            <Link href="/login" className="mt-4 flex min-h-12 items-center justify-center rounded-2xl bg-ink px-4 font-semibold text-surface">{t("continue")}</Link>
          </>
        ) : (
          <p role="status" className="text-sm">{t("callback")}</p>
        )}
      </Card>
    </div>
  );
}
