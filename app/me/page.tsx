"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import clsx from "clsx";
import { ChevronRight, Download, Library, Minus, Plus, Shield, Trash2 } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { Button, Card, Pill, Segmented, SectionTitle, Toggle } from "@/components/ui";
import { Mascot } from "@/components/Mascot";
import { defaultLang, useApp } from "@/lib/store";
import { LANG_META } from "@/lib/content";
import { LANG_SOFT } from "@/lib/langStyle";
import type { LangCode } from "@/lib/types";
import type { Anchor } from "@/lib/core/sizing";
import { supabase } from "@/lib/supabase";
import { cancelPendingSync, flushPendingSync, useAuth } from "@/components/SyncProvider";
import { loadOwnerSnapshot } from "@/lib/ownerSnapshot";
import { currentDisplay } from "@/lib/display";

const ALL: LangCode[] = ["ja", "es", "fr"];

export default function Me() {
  const t = useTranslations("me");
  const tc = useTranslations("common");
  const app = useApp();
  const router = useRouter();
  const { phase, email, unsynced, syncing } = useAuth();
  const [pulse, setPulse] = useState("");
  const [pulseSent, setPulseSent] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [display, setDisplay] = useState({ standalone: false, ios: false });
  const [formOpen, setFormOpen] = useState(false);
  const [firstEntry, setFirstEntry] = useState("");
  const [secondEntry, setSecondEntry] = useState("");
  const [oneTimeCode, setOneTimeCode] = useState("");
  // Supabase may insist on a fresh proof of identity before a password is set: it emails a one-time code.
  const [needsCode, setNeedsCode] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState<"save" | "send" | null>(null);
  const [formNote, setFormNote] = useState<{ tone: "ok" | "bad" | "info"; text: string } | null>(null);
  // Install and password hints depend on where the app is running (browser tab or Home Screen app).
  useEffect(() => { setDisplay(currentDisplay()); }, []);
  const updateLang = (code: LangCode, p: Partial<(typeof app.langs)[number]>) => app.set({ langs: app.langs.map((l) => (l.code === code ? { ...l, ...p } : l)) });
  // The status never claims more than is true: an account that is still being reconciled, or could not be
  // reached, says so instead of "synced".
  const accountStatus = !email && (phase === "guest" || phase === "hydrating") ? tc("guestAccount")
    : phase === "connecting" ? t("connecting")
      : phase === "offline" ? (email ? t("offline") : unsynced > 0 ? t("keptOwnerData") : t("ownerWithoutSession"))
        : unsynced > 0 ? t("unsynced", { n: unsynced })
          : syncing ? t("syncing") : tc("syncedAccount");
  const accountTone = phase === "ready" && unsynced === 0 ? "text-ink-3" : "text-near";
  const useDeviceSettings = () => {
    const saved = loadOwnerSnapshot("guest");
    const guest = saved?.state;
    if (guest) {
      app.set({
        displayName: String(guest.displayName || app.displayName),
        uiLang: guest.uiLang === "en" ? "en" : "zh",
        anchor: guest.anchor as typeof app.anchor,
        sessionsPerDay: Number(guest.sessionsPerDay),
        silent: Boolean(guest.silent),
        autoAdjust: Boolean(guest.autoAdjust),
        reminder: Boolean(guest.reminder),
        reminderTime: String(guest.reminderTime ?? "20:30"),
        furigana: guest.furigana as typeof app.furigana,
        showStress: guest.showStress !== false,
        showSilent: guest.showSilent !== false,
        showGender: guest.showGender !== false,
        fontScale: Number(guest.fontScale ?? 1),
        langs: app.langs.map((lang) => {
          const preference = (guest.langs as typeof app.langs | undefined)?.find((item) => item.code === lang.code);
          if (!preference) return lang;
          const { mode, dailyLimit, accent } = preference;
          return { ...lang, mode, dailyLimit, accent };
        }),
      });
    }
    app.set({ settingsChoice: false });
  };
  const missing = ALL.filter((c) => !app.langs.find((l) => l.code === c));
  const sinceDate = Object.keys(app.doneByDate).sort()[0];

  const deleteAccount = async () => {
    setDeleteError("");
    if (supabase && email) {
      setDeleting(true);
      try {
        const { error } = await supabase.rpc("delete_my_account");
        if (error) throw error;
      } catch {
        setDeleteError(t("deleteFailed"));
        setDeleting(false);
        return;
      }
      cancelPendingSync();
      await supabase.auth.signOut().catch(() => undefined);
      useApp.getState().reset();
      // A full navigation gives the page a fresh sync engine; the old one was stopped on purpose.
      window.location.assign(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/onboarding/`);
      return;
    }
    app.reset();
    router.replace("/onboarding");
  };

  // A password lets the installed (Home Screen) app sign in on its own: email links always open in the browser.
  const sendCode = async () => {
    if (!supabase) return;
    setBusy("send");
    setFormNote(null);
    try {
      const { error } = await supabase.auth.reauthenticate();
      if (error) {
        setCodeSent(false);
        setFormNote({ tone: "bad", text: t("passwordCodeFailed", { msg: error.message }) });
      } else {
        setNeedsCode(true);
        setCodeSent(true);
        setOneTimeCode("");
        setFormNote({ tone: "info", text: t("passwordCodeSent") });
      }
    } catch (error) {
      setFormNote({ tone: "bad", text: t("passwordCodeFailed", { msg: error instanceof Error ? error.message : "" }) });
    } finally {
      setBusy(null);
    }
  };

  const savePassword = async () => {
    if (!supabase || busy) return;
    if (firstEntry.length < 8) { setFormNote({ tone: "bad", text: t("passwordShort") }); return; }
    if (firstEntry !== secondEntry) { setFormNote({ tone: "bad", text: t("passwordMismatch") }); return; }
    if (codeSent && !oneTimeCode.trim()) { setFormNote({ tone: "bad", text: t("passwordCodeWrong") }); return; }
    setBusy("save");
    setFormNote(null);
    try {
      const attributes: { password: string; nonce?: string } = { password: firstEntry };
      if (codeSent) attributes.nonce = oneTimeCode.trim();
      const { error } = await supabase.auth.updateUser(attributes);
      if (!error) {
        setFormNote({ tone: "ok", text: t("passwordSaved") });
        setFirstEntry("");
        setSecondEntry("");
        setOneTimeCode("");
        setNeedsCode(false);
        setCodeSent(false);
      } else if (error.code === "reauthentication_not_valid") {
        setFormNote({ tone: "bad", text: t("passwordCodeWrong") });
      } else if (error.code === "reauthentication_needed" || /reauthenticat/i.test(error.message)) {
        setNeedsCode(true);
        setBusy(null);
        await sendCode();
      } else setFormNote({ tone: "bad", text: t("passwordFailed", { msg: error.message }) });
    } catch (error) {
      setFormNote({ tone: "bad", text: t("passwordFailed", { msg: error instanceof Error ? error.message : "" }) });
    } finally {
      setBusy(null);
    }
  };

  const exportData = () => {
    const s = useApp.getState();
    const data = Object.fromEntries(Object.entries(s).filter(([, v]) => typeof v !== "function"));
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "lingloom-export.json";
    a.click();
  };

  return (
    <div>
      <TopBar where={t("where")} />
      <div className="px-5">
        <div className="flex items-center gap-3">
          <Mascot mood="happy" size={56} />
          <div className="flex-1">
            <input value={app.displayName} onChange={(e) => app.set({ displayName: e.target.value })} placeholder={t("namePh")} className="w-full bg-transparent text-xl font-bold outline-none placeholder:text-ink-3" />
            {sinceDate && <p className="text-xs text-ink-3">{t("sinceDate", { date: sinceDate })}</p>}
          </div>
        </div>

        {supabase && (
          <>
            <SectionTitle>{tc("account")}</SectionTitle>
            <Card className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{email ?? tc("loginToSync")}</p>
                <p role="status" data-phase={phase} className={clsx("text-xs", accountTone)}>{accountStatus}</p>
              </div>
              {email ? (
                <Button variant="secondary" className="min-h-11" onClick={() => { void (async () => { await flushPendingSync(); await supabase?.auth.signOut(); })(); }}>{tc("signOut")}</Button>
              ) : (
                <Link href="/login" className="flex min-h-11 items-center rounded-xl bg-ink px-4 text-sm font-semibold text-surface">{tc("login")}</Link>
              )}
            </Card>
            {app.settingsChoice && (
              <Card tone="output" className="mt-2">
                <p className="font-semibold">{t("settingsChoiceTitle")}</p>
                <p className="mt-1 text-sm text-ink-2">{t("settingsChoiceBody")}</p>
                <div className="mt-3 flex gap-2">
                  <Button variant="secondary" className="min-h-11 flex-1" onClick={() => app.set({ settingsChoice: false })}>{t("keepAccountSettings")}</Button>
                  <Button className="min-h-11 flex-1" onClick={useDeviceSettings}>{t("useDeviceSettings")}</Button>
                </div>
              </Card>
            )}
            {email && (
              <Card className="mt-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold">{t("setPassword")}</p>
                  <Button variant="secondary" className="min-h-11" onClick={() => { setFormOpen((open) => !open); setFormNote(null); setNeedsCode(false); setCodeSent(false); setOneTimeCode(""); }}>
                    {formOpen ? tc("cancel") : t("setPassword")}
                  </Button>
                </div>
                <p className="mt-1 text-xs text-ink-3">{t("setPasswordSub")}</p>
                {formOpen && (
                  <form className="mt-3 space-y-2" onSubmit={(event) => { event.preventDefault(); void savePassword(); }}>
                    <label htmlFor="pw-new" className="sr-only">{t("newPassword")}</label>
                    <input id="pw-new" type="password" autoComplete="new-password" required value={firstEntry} onChange={(event) => setFirstEntry(event.target.value)} placeholder={t("newPassword")} className="min-h-12 w-full rounded-2xl border border-line bg-surface px-4 text-base outline-none focus:border-ink" />
                    <label htmlFor="pw-confirm" className="sr-only">{t("confirmPassword")}</label>
                    <input id="pw-confirm" type="password" autoComplete="new-password" required value={secondEntry} onChange={(event) => setSecondEntry(event.target.value)} placeholder={t("confirmPassword")} className="min-h-12 w-full rounded-2xl border border-line bg-surface px-4 text-base outline-none focus:border-ink" />
                    {needsCode && codeSent && (
                      <label htmlFor="pw-code" className="sr-only">{t("passwordCodePlaceholder")}</label>
                    )}
                    {needsCode && codeSent && (
                      <input id="pw-code" inputMode="numeric" autoComplete="one-time-code" required value={oneTimeCode} onChange={(event) => setOneTimeCode(event.target.value)} placeholder={t("passwordCodePlaceholder")} className="min-h-12 w-full rounded-2xl border border-line bg-surface px-4 text-base outline-none focus:border-ink" />
                    )}
                    <div className="flex gap-2">
                      <Button type="submit" block className="flex-1" disabled={busy !== null || !firstEntry || !secondEntry || (codeSent && !oneTimeCode.trim())}>{t("savePassword")}</Button>
                      {needsCode && <Button variant="secondary" className="min-h-13" disabled={busy !== null} onClick={() => { void sendCode(); }}>{busy === "send" ? t("passwordSending") : codeSent ? t("passwordResend") : t("passwordCodeAgain")}</Button>}
                    </div>
                  </form>
                )}
                {formNote && <p role={formNote.tone === "bad" ? "alert" : "status"} className={clsx("mt-2 text-sm", formNote.tone === "ok" ? "text-ok" : formNote.tone === "bad" ? "text-bad" : "text-ink-2")}>{formNote.text}</p>}
              </Card>
            )}
            {display.ios && !display.standalone && (
              <Card className="mt-2">
                <p className="font-semibold">{t("installTitle")}</p>
                <p className="mt-1 text-sm text-ink-2">{t("installSub")}</p>
              </Card>
            )}
          </>
        )}

        <Link href="/library">
          <Card className="mt-4 flex items-center gap-3">
            <Library size={20} className="text-vocab-ink" />
            <div className="flex-1"><p className="font-semibold">{t("library")}</p><p className="text-xs text-ink-3">{t("librarySub", { n: app.library.length })}</p></div>
            <ChevronRight size={18} className="text-ink-3" />
          </Card>
        </Link>

        <SectionTitle>{t("langs")}</SectionTitle>
        <div className="space-y-2">
          {app.langs.map((l) => (
            <Card key={l.code}>
              <div className="flex items-center gap-3">
                <span className={clsx("flex h-10 w-10 items-center justify-center rounded-2xl font-bold", LANG_SOFT[l.code])}>{LANG_META[l.code].flagText}</span>
                <div className="flex-1">
                  <p className="font-semibold">{LANG_META[l.code].name[app.uiLang]}</p>
                  <p className="text-xs text-ink-3">{tc("themeN", { n: l.theme })}</p>
                </div>
                <div className="w-36"><Segmented value={l.mode} onChange={(v) => updateLang(l.code, { mode: v })} options={[{ value: "main", label: tc("main") }, { value: "light", label: tc("light") }]} /></div>
              </div>
              {l.mode === "main" && (
                <div className="mt-3 flex items-center justify-between border-t border-line pt-3 text-sm">
                  <span>{t("dailyLimit")}</span>
                  <div className="flex items-center gap-2">
                    <button aria-label="-" onClick={() => updateLang(l.code, { dailyLimit: Math.max(5, l.dailyLimit - 1) })} className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-2"><Minus size={16} /></button>
                    <span className="w-6 text-center font-semibold">{l.dailyLimit}</span>
                    <button aria-label="+" onClick={() => updateLang(l.code, { dailyLimit: Math.min(20, l.dailyLimit + 1) })} className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-2"><Plus size={16} /></button>
                  </div>
                </div>
              )}
              {l.code === "es" && (
                <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3 text-sm">
                  <span>{t("accent")}</span>
                  <div className="w-44"><Segmented value={l.accent ?? "latam"} onChange={(v) => updateLang("es", { accent: v })} options={[{ value: "latam", label: t("latam") }, { value: "spain", label: t("spain") }]} /></div>
                </div>
              )}
            </Card>
          ))}
          {missing.map((c) => (
            <button key={c} onClick={() => app.set({ langs: [...app.langs, defaultLang(c)] })} className="flex min-h-13 w-full items-center gap-2 rounded-card border border-dashed border-line px-4 text-sm text-ink-2">
              <Plus size={16} /> {t("addLang", { lang: LANG_META[c].name[app.uiLang] })}
            </button>
          ))}
        </div>

        <SectionTitle>{t("study")}</SectionTitle>
        <Card className="space-y-4">
          <div>
            <p className="mb-2 text-sm">{t("anchor")}</p>
            <Segmented<Anchor> value={app.anchor} onChange={(v) => app.set({ anchor: v })} options={[5, 10, 15].map((m) => ({ value: m as Anchor, label: tc("minutes", { n: m }) }))} />
            <p className="mt-1 text-[11px] text-ink-3">{t("anchorNote")}</p>
          </div>
          <Row label={t("silent")} sub={t("silentSub")}><Toggle checked={app.silent} onChange={(v) => app.set({ silent: v })} label={t("silent")} /></Row>
          <Row label={t("autoAdjust")} sub={t("autoAdjustSub")}><Toggle checked={app.autoAdjust} onChange={(v) => app.set({ autoAdjust: v })} label={t("autoAdjust")} /></Row>
          <Row label={t("reminder")} sub={t("reminderSub")}><Toggle checked={app.reminder} onChange={(v) => app.set({ reminder: v })} label={t("reminder")} /></Row>
          {app.reminder && (
            <div className="flex items-center justify-between text-sm">
              <span>{t("reminderTime")}</span>
              <input type="time" value={app.reminderTime} onChange={(e) => app.set({ reminderTime: e.target.value })} className="min-h-11 rounded-xl bg-surface-2 px-3" />
            </div>
          )}
          {app.reminder && <p className="rounded-xl bg-output-soft p-2 text-[11px] text-output-ink">{t("iosNote")}</p>}
        </Card>

        <SectionTitle>{t("display")}</SectionTitle>
        <Card className="space-y-4">
          <div>
            <p className="mb-2 text-sm">{t("uiLang")}</p>
            <Segmented value={app.uiLang} onChange={(v) => app.set({ uiLang: v })} options={[{ value: "zh", label: "中文" }, { value: "en", label: "English" }]} />
          </div>
          <div>
            <p className="mb-2 text-sm">{t("fontSize")}</p>
            <Segmented value={app.fontScale} onChange={(v) => app.set({ fontScale: v })} options={[{ value: 0.9, label: "A-" }, { value: 1, label: "A" }, { value: 1.15, label: "A+" }]} />
          </div>
        </Card>

        <SectionTitle>{t("pulse")}</SectionTitle>
        <Card tone="output">
          {pulseSent ? (
            <p className="text-sm">{t("pulseThanks")}</p>
          ) : (
            <>
              <p className="text-sm">{t("pulseQ")}</p>
              <textarea value={pulse} onChange={(e) => setPulse(e.target.value)} rows={2} className="mt-2 w-full rounded-xl bg-surface p-2 text-sm outline-none" />
              <div className="mt-2 flex gap-2">
                <Button variant="secondary" className="min-h-10 flex-1" disabled={!pulse.trim()} onClick={() => setPulseSent(true)}>{t("send")}</Button>
                <Button variant="ghost" className="min-h-10" onClick={() => setPulseSent(true)}>{tc("skip")}</Button>
              </div>
            </>
          )}
        </Card>

        <SectionTitle>{t("data")}</SectionTitle>
        <Card className="divide-y divide-line p-0">
          <button onClick={exportData} className="flex min-h-13 w-full items-center gap-3 px-4 text-left text-sm"><Download size={18} />{t("export")}</button>
          <Link href="/admin" className="flex min-h-13 w-full items-center gap-3 px-4 text-sm"><Shield size={18} />{t("admin")}<Pill className="ml-auto">admin</Pill></Link>
          <button onClick={() => setConfirmDel(true)} className="flex min-h-13 w-full items-center gap-3 px-4 text-left text-sm text-bad"><Trash2 size={18} />{t("delete")}</button>
        </Card>
        {confirmDel && (
          <Card className="mt-2 animate-rise border border-bad">
            <p className="text-sm">{t("deleteConfirm")}</p>
            {deleteError && <p role="alert" className="mt-2 text-sm text-bad">{deleteError}</p>}
            <div className="mt-3 flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => setConfirmDel(false)}>{tc("cancel")}</Button>
              <button disabled={deleting} className="min-h-11 flex-1 rounded-2xl bg-bad font-semibold text-surface disabled:opacity-60" onClick={() => { void deleteAccount(); }}>{t("deleteYes")}</button>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

function Row({ label, sub, children }: { label: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <p className="text-sm">{label}</p>
        {sub && <p className="text-[11px] text-ink-3">{sub}</p>}
      </div>
      {children}
    </div>
  );
}
