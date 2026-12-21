"use client";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { KeyRound, Link2 } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { Button, Card, Segmented } from "@/components/ui";
import { Mascot } from "@/components/Mascot";
import { LOGIN_INTENT_KEY } from "@/lib/loginIntent";
import { supabase } from "@/lib/supabase";
import { useApp } from "@/lib/store";
import { currentDisplay, signInErrorKey } from "@/lib/display";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
type Mode = "link" | "password";

export default function Login() {
  const t = useTranslations("auth");
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("link");
  const [standalone, setStandalone] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  // A magic-link email opens in the browser, never inside an installed web app,
  // so an installed app (iOS Home Screen icon) starts on password sign-in.
  useEffect(() => {
    const display = currentDisplay();
    setStandalone(display.standalone);
    if (display.standalone) setMode("password");
  }, []);

  const emailField = (
    <>
      <label htmlFor="login-email" className="sr-only">{t("email")}</label>
      <input
        id="login-email"
        type="email"
        autoComplete="email"
        autoCapitalize="none"
        spellCheck={false}
        required
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        placeholder={t("emailPlaceholder")}
        className="min-h-12 w-full rounded-2xl border border-line bg-surface px-4 text-base outline-none focus:border-ink"
      />
    </>
  );

  const submitLink = async (event: FormEvent<HTMLFormElement>) => {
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

  const submitPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase || sending) return;
    setSending(true);
    setError("");
    const normalizedEmail = email.trim().toLowerCase();
    window.localStorage.setItem(LOGIN_INTENT_KEY, JSON.stringify({ email: normalizedEmail, at: Date.now() }));
    try {
      const { data: { user }, error: signInError } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password });
      if (signInError || !user) {
        window.localStorage.removeItem(LOGIN_INTENT_KEY);
        const key = signInError ? signInErrorKey(signInError.message) : null;
        setError(key ? t(key) : (signInError?.message ?? ""));
        return;
      }
      // The local store now mirrors the cloud (or the pull failed and the guest state stays).
      await syncedOrTimedOut(user.id);
      router.replace(useApp.getState().onboarded ? "/today" : "/onboarding");
    } catch (signInError) {
      window.localStorage.removeItem(LOGIN_INTENT_KEY);
      setError(signInError instanceof Error ? signInError.message : "");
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
          <Segmented
            value={mode}
            onChange={setMode}
            options={[{ value: "link", label: t("tabLink") }, { value: "password", label: t("tabPassword") }]}
          />
          {mode === "link" ? (
            sent ? (
              <div role="status" className="mt-5">
                <h1 className="text-xl font-bold">{t("sentTitle")}</h1>
                <p className="mt-2 text-sm text-ink-2">{t("sent", { email })}</p>
                <Button variant="ghost" className="mt-3 min-h-11" onClick={() => setMode("password")}>{t("usePasswordInstead")}</Button>
              </div>
            ) : (
              <form className="mt-5 space-y-3" onSubmit={submitLink}>
                <h1 className="text-xl font-bold">{t("title")}</h1>
                <p className="text-sm text-ink-2">{t("sub")}</p>
                {emailField}
                {standalone && <p className="rounded-xl bg-output-soft p-3 text-sm text-output-ink">{t("linkInAppNote")}</p>}
                {error && <p role="alert" className="text-sm text-bad">{t("sendFailed")} {error}</p>}
                <Button block type="submit" disabled={sending}>{sending ? t("sending") : t("send")}</Button>
              </form>
            )
          ) : (
            <form className="mt-5 space-y-3" onSubmit={submitPassword}>
              <h1 className="text-xl font-bold">{t("passwordTitle")}</h1>
              <p className="text-sm text-ink-2">{t("passwordSub")}</p>
              {emailField}
              <label htmlFor="login-password" className="sr-only">{t("password")}</label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={t("passwordPlaceholder")}
                className="min-h-12 w-full rounded-2xl border border-line bg-surface px-4 text-base outline-none focus:border-ink"
              />
              {error && <p role="alert" className="text-sm text-bad">{error}</p>}
              <Button block type="submit" disabled={sending || !password}>
                <KeyRound size={16} />
                {sending ? t("signingIn") : t("signIn")}
              </Button>
              <p className="flex items-start gap-2 text-xs text-ink-3"><Link2 size={14} className="mt-0.5 shrink-0" />{t("noPasswordYet")}</p>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}

/** Waits until the cloud data for this user has been pulled into the local store (or gives up after 10 s). */
function syncedOrTimedOut(userId: string): Promise<void> {
  if (useApp.getState().ownerId === userId) return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = useApp.subscribe(() => {
      if (useApp.getState().ownerId !== userId) return;
      clearTimeout(timer);
      unsubscribe();
      resolve();
    });
    const timer = setTimeout(() => { unsubscribe(); resolve(); }, 10_000);
  });
}
