"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { TopBar } from "@/components/TopBar";
import { Button, Card } from "@/components/ui";
import { Mascot } from "@/components/Mascot";
import { LOGIN_INTENT_KEY } from "@/lib/loginIntent";
import { supabase } from "@/lib/supabase";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export default function Login() {
  const t = useTranslations("auth");
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase || sending) return;
    setSending(true);
    setError("");
    const normalizedEmail = email.trim().toLowerCase();
    window.localStorage.setItem(LOGIN_INTENT_KEY, JSON.stringify({ email: normalizedEmail, at: Date.now() }));
    try {
      const { error: sendError } = await supabase.auth.signInWithOtp({
        email: normalizedEmail,
        options: { emailRedirectTo: `${window.location.origin}${basePath}/auth/callback/` },
      });
      if (sendError) {
        window.localStorage.removeItem(LOGIN_INTENT_KEY);
        setError(sendError.message);
      }
      else setSent(true);
    } catch (sendError) {
      window.localStorage.removeItem(LOGIN_INTENT_KEY);
      setError(sendError instanceof Error ? sendError.message : "");
    } finally {
      setSending(false);
    }
  };

  if (!supabase) return null;

  return (
    <div className="min-h-dvh">
      <TopBar where={t("title")} close={() => router.back()} />
      <div className="px-5 pt-6">
        <Mascot mood="thinking" size={88} />
        <Card className="mt-4">
          {sent ? (
            <div role="status">
              <h1 className="text-xl font-bold">{t("sentTitle")}</h1>
              <p className="mt-2 text-sm text-ink-2">{t("sent", { email })}</p>
            </div>
          ) : (
            <>
              <h1 className="text-xl font-bold">{t("title")}</h1>
              <p className="mt-2 text-sm text-ink-2">{t("sub")}</p>
              <form className="mt-5 space-y-3" onSubmit={submit}>
                <label htmlFor="login-email" className="sr-only">{t("email")}</label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder={t("emailPlaceholder")}
                  className="min-h-12 w-full rounded-2xl border border-line bg-surface px-4 text-base outline-none focus:border-ink"
                />
                {error && <p role="alert" className="text-sm text-bad">{t("sendFailed")} {error}</p>}
                <Button block type="submit" disabled={sending}>{sending ? t("sending") : t("send")}</Button>
              </form>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
