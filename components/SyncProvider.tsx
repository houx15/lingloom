"use client";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { initializeUserSync, changedSyncSlices, pushChangedSlices, reportSyncError, SYNC_ERROR_EVENT, type SyncSlice, type SyncState } from "@/lib/sync";
import { supabase } from "@/lib/supabase";
import { useApp } from "@/lib/store";

const AuthContext = createContext<{ email: string | null }>({ email: null });
let cancelPendingSyncHandle: (() => void) | null = null;
let flushPendingSyncHandle: (() => Promise<void>) | null = null;

export const useAuth = () => useContext(AuthContext);

export async function flushPendingSync() {
  await flushPendingSyncHandle?.();
}

export function cancelPendingSync() {
  cancelPendingSyncHandle?.();
}

export function SyncProvider({ children }: { children: ReactNode }) {
  const t = useTranslations("sync");
  const [email, setEmail] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const userId = useRef<string | null>(null);
  const ready = useRef(false);
  const generation = useRef(0);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    let hideToast: ReturnType<typeof setTimeout> | undefined;
    let previous: SyncState | null = null;
    const pending = new Set<SyncSlice>();
    const cancelPending = () => {
      if (debounce) clearTimeout(debounce);
      debounce = undefined;
      previous = null;
      pending.clear();
      userId.current = null;
      ready.current = false;
      generation.current++;
    };
    cancelPendingSyncHandle = cancelPending;

    const showFailure = () => {
      if (!active) return;
      setFailed(true);
      if (hideToast) clearTimeout(hideToast);
      hideToast = setTimeout(() => setFailed(false), 4500);
    };

    const handleErrorEvent = () => showFailure();
    window.addEventListener(SYNC_ERROR_EVENT, handleErrorEvent);

    const syncUser = async (id: string, email: string | null | undefined) => {
      if (userId.current === id) return;
      const seq = ++generation.current;
      userId.current = id;
      ready.current = false;
      try {
        await initializeUserSync(id, email);
        if (!active || seq !== generation.current) return;
        ready.current = true;
        setFailed(false);
      } catch (error) {
        if (!active || seq !== generation.current) return;
        userId.current = null;
        reportSyncError(error);
      }
    };

    const flush = async () => {
      const id = userId.current;
      const before = previous;
      const slices = new Set(pending);
      previous = null;
      pending.clear();
      if (!id || !before || !slices.size || !ready.current) return;
      try {
        await pushChangedSlices(id, useApp.getState(), before, slices);
        setFailed(false);
      } catch (error) {
        reportSyncError(error);
      }
    };
    flushPendingSyncHandle = flush;

    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    const flushOnPageHide = () => { void flush(); };
    document.addEventListener("visibilitychange", flushWhenHidden);
    window.addEventListener("pagehide", flushOnPageHide);

    const unsubscribeStore = useApp.subscribe((state, oldState) => {
      if (!userId.current || !ready.current) return;
      const changed = changedSyncSlices(oldState, state);
      if (!changed.size) return;
      if (!previous) previous = oldState;
      changed.forEach((slice) => pending.add(slice));
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => { void flush(); }, 800);
    });

    const signOut = () => {
      generation.current++;
      userId.current = null;
      ready.current = false;
      pending.clear();
      previous = null;
      if (debounce) clearTimeout(debounce);
      useApp.getState().reset();
      setFailed(false);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setEmail(session?.user.email ?? null);
      if (event === "SIGNED_OUT") {
        signOut();
      } else if (session && (event === "SIGNED_IN" || event === "INITIAL_SESSION")) {
        setTimeout(() => { void syncUser(session.user.id, session.user.email); }, 0);
      }
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) {
        reportSyncError(error);
        return;
      }
      const session = data.session;
      setEmail(session?.user.email ?? null);
      if (session) void syncUser(session.user.id, session.user.email);
    }).catch((error: unknown) => {
      if (active) reportSyncError(error);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
      unsubscribeStore();
      window.removeEventListener(SYNC_ERROR_EVENT, handleErrorEvent);
      document.removeEventListener("visibilitychange", flushWhenHidden);
      window.removeEventListener("pagehide", flushOnPageHide);
      cancelPending();
      if (cancelPendingSyncHandle === cancelPending) cancelPendingSyncHandle = null;
      if (flushPendingSyncHandle === flush) flushPendingSyncHandle = null;
      if (hideToast) clearTimeout(hideToast);
    };
  }, []);

  return (
    <AuthContext.Provider value={{ email }}>
      {children}
      {supabase && failed && (
        <div role="status" className="fixed bottom-20 left-1/2 z-50 w-[calc(100%-2rem)] max-w-[390px] -translate-x-1/2 rounded-2xl bg-output-soft px-4 py-3 text-center text-sm text-output-ink shadow-card">
          {t("failure")}
        </div>
      )}
    </AuthContext.Provider>
  );
}
