"use client";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  acknowledge,
  changedSyncSlices,
  dirtySlices,
  initializeUserSync,
  outboxCount,
  planPush,
  pushOutbox,
  recordChanges,
  reportSyncError,
  SYNC_ERROR_EVENT,
} from "@/lib/sync";
import { supabase } from "@/lib/supabase";
import { useApp } from "@/lib/store";
import { saveOwnerSnapshot } from "@/lib/ownerSnapshot";

export type SyncStatus = { email: string | null; unsynced: number; syncing: boolean };

const AuthContext = createContext<SyncStatus>({ email: null, unsynced: 0, syncing: false });
const RETRY_DELAYS_MS = [5_000, 15_000, 30_000, 60_000, 120_000, 300_000];
let flushPendingSyncHandle: (() => Promise<void>) | null = null;
let cancelPendingSyncHandle: (() => void) | null = null;

export const useAuth = () => useContext(AuthContext);

/** Writes everything pending if the cloud is reachable; resolves even when some of it is still unsynced. */
export async function flushPendingSync() {
  await flushPendingSyncHandle?.();
}

export function cancelPendingSync() {
  cancelPendingSyncHandle?.();
}

/**
 * Keeps the local store and the cloud in step. The local store is the source of truth: every change is
 * recorded in a persisted outbox and only cleared once its write succeeded, so a failed write, a killed
 * page or a sign-out never loses work, and a later pull merges instead of replacing.
 */
export function SyncProvider({ children }: { children: ReactNode }) {
  const t = useTranslations("sync");
  const [email, setEmail] = useState<string | null>(null);
  const [unsynced, setUnsynced] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [failed, setFailed] = useState(false);
  const userId = useRef<string | null>(null);
  const initialised = useRef(false);
  const ready = useRef(false);
  const generation = useRef(0);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let hideToast: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let inFlight: Promise<void> | null = null;
    let running = false;

    const clearTimers = () => {
      clearTimeout(debounce);
      clearTimeout(retry);
      debounce = retry = undefined;
    };
    const cancelPending = () => {
      clearTimers();
      userId.current = null;
      initialised.current = false;
      ready.current = false;
      generation.current++;
    };
    cancelPendingSyncHandle = cancelPending;

    const showFailure = () => {
      if (!active) return;
      setFailed(true);
      if (hideToast) clearTimeout(hideToast);
      hideToast = setTimeout(() => setFailed(false), 6000);
    };
    const handleErrorEvent = () => showFailure();

    function scheduleRetry() {
      const delay = RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length - 1)]!;
      failures += 1;
      clearTimeout(retry);
      retry = setTimeout(() => { void refresh().then(() => flush()); }, delay);
    }

    /** Pulls again when the last pull failed (the cloud was unreachable), then writes what is pending. */
    async function refresh() {
      const id = userId.current;
      if (!id || initialised.current) return;
      const seq = ++generation.current;
      try {
        await initializeUserSync(id);
        if (!active || seq !== generation.current) return;
        initialised.current = true;
        ready.current = true;
        failures = 0;
        setFailed(false);
        setUnsynced(outboxCount(useApp.getState().outbox));
      } catch (error) {
        if (!active || seq !== generation.current) return;
        reportSyncError(error);
        showFailure();
        scheduleRetry();
      }
    }

    function flush(): Promise<void> {
      const id = userId.current;
      if (running) return inFlight ?? Promise.resolve();
      if (!id || !ready.current) return Promise.resolve();
      running = true;
      inFlight = (async () => {
        setSyncing(true);
        try {
          for (let round = 0; round < 5; round++) {
            const state = useApp.getState();
            if (!active || state.ownerId !== id || !dirtySlices(state.outbox).length) break;
            const plan = planPush(id, state, state.outbox);
            const outcome = await pushOutbox(id, plan);
            const after = useApp.getState();
            if (!active || after.ownerId !== id) break;
            useApp.setState({ outbox: acknowledge(after.outbox, outcome.pushed, id, after) });
            setUnsynced(outboxCount(useApp.getState().outbox));
            if (outcome.failed.length) {
              showFailure();
              scheduleRetry();
              return;
            }
            failures = 0;
          }
        } catch (error) {
          // Anything unexpected leaves the outbox untouched, so the changes are still retried.
          if (!active) return;
          reportSyncError(error);
          showFailure();
          scheduleRetry();
        } finally {
          running = false;
          inFlight = null;
          if (active) setSyncing(false);
        }
      })();
      return inFlight;
    }
    flushPendingSyncHandle = flush;

    const syncUser = async (id: string, mail: string | null | undefined) => {
      if (userId.current === id && initialised.current) return;
      const seq = ++generation.current;
      userId.current = id;
      initialised.current = false;
      ready.current = false;
      setEmail(mail ?? null);
      const ownData = useApp.getState().ownerId === id;
      try {
        await initializeUserSync(id);
        if (!active || seq !== generation.current) return;
        initialised.current = true;
        ready.current = true;
        failures = 0;
        setFailed(false);
        setUnsynced(outboxCount(useApp.getState().outbox));
        void flush();
      } catch (error) {
        if (!active || seq !== generation.current) return;
        reportSyncError(error);
        showFailure();
        // Offline while this account's own data is on the device: keep using it and keep recording
        // changes; they are reconciled once the cloud answers. With someone else's or guest data, wait.
        ready.current = ownData && useApp.getState().ownerId === id;
        scheduleRetry();
      }
    };

    const unsubscribeStore = useApp.subscribe((state, oldState) => {
      const id = userId.current;
      if (!id || !ready.current || state.ownerId !== id) return;
      const slices = changedSyncSlices(oldState, state);
      if (!slices.size) return;
      useApp.setState({ outbox: recordChanges(state.outbox, oldState, state, slices) });
      setUnsynced(outboxCount(useApp.getState().outbox));
      clearTimeout(debounce);
      debounce = setTimeout(() => { void flush(); }, 800);
    });

    const signOut = () => {
      const id = userId.current;
      clearTimers();
      generation.current++;
      userId.current = null;
      initialised.current = false;
      ready.current = false;
      const state = useApp.getState();
      // Whatever the cloud never confirmed stays on this device under that account.
      if (id && state.ownerId === id) saveOwnerSnapshot(id, state);
      useApp.getState().reset();
      setUnsynced(0);
      setFailed(false);
    };

    const whenBack = () => { void refresh().then(() => flush()); };
    const whenVisible = () => { if (document.visibilityState === "visible") whenBack(); };
    const whenHidden = () => { void flush(); };

    window.addEventListener(SYNC_ERROR_EVENT, handleErrorEvent);
    window.addEventListener("online", whenBack);
    window.addEventListener("pageshow", whenBack);
    window.addEventListener("pagehide", whenHidden);
    document.addEventListener("visibilitychange", whenVisible);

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
      window.removeEventListener("online", whenBack);
      window.removeEventListener("pageshow", whenBack);
      window.removeEventListener("pagehide", whenHidden);
      document.removeEventListener("visibilitychange", whenVisible);
      cancelPending();
      if (cancelPendingSyncHandle === cancelPending) cancelPendingSyncHandle = null;
      if (flushPendingSyncHandle === flush) flushPendingSyncHandle = null;
      if (hideToast) clearTimeout(hideToast);
    };
  }, []);

  return (
    <AuthContext.Provider value={{ email, unsynced, syncing }}>
      {children}
      {supabase && failed && (
        <div role="status" className="fixed bottom-20 left-1/2 z-50 w-[calc(100%-2rem)] max-w-[390px] -translate-x-1/2 rounded-2xl bg-output-soft px-4 py-3 text-center text-sm text-output-ink shadow-card">
          {t("failure")}
        </div>
      )}
    </AuthContext.Provider>
  );
}
