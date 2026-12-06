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
    let active = true;
    void (async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const tokenHash = params.get("token_hash");
        const otpType = params.get("type") as Parameters<typeof supabase.auth.verifyOtp>[0]["type"] | null;
        const code = params.get("code");
        let sessionUserId: string | null = null;

        if (tokenHash && otpType) {
          const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: otpType });
          if (error) throw error;
          sessionUserId = data.session?.user.id ?? null;
        } else if (code) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
          sessionUserId = data.session?.user.id ?? null;
        } else {
          const hash = new URLSearchParams(window.location.hash.slice(1));
          const accessToken = hash.get("access_token");
          const refreshToken = hash.get("refresh_token");
          if (accessToken && refreshToken) {
            const { data, error } = await supabase.auth.setSession({
              access_token: accessToken,
              refresh_token: refreshToken,
            });
            if (error) throw error;
            sessionUserId = data.session?.user.id ?? null;
          }
        }

        if (!active) return;
        if (!sessionUserId) throw new Error("Authentication callback did not return a session");
        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select("onboarded")
          .eq("user_id", sessionUserId)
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
