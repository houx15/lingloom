"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { SYNC_ERROR_EVENT } from "@/lib/sync";
import { supabase } from "@/lib/supabase";
import { createSyncEngine, type SyncStatus } from "@/lib/syncEngine";

const IDLE: SyncStatus = { phase: "hydrating", email: null, unsynced: 0, syncing: false };
const AuthContext = createContext<SyncStatus>(IDLE);
let flushBeforeLeaving: (() => Promise<void>) | null = null;
let stopEngine: (() => void) | null = null;

export const useAuth = () => useContext(AuthContext);

/** Writes everything pending if the cloud is reachable; resolves even when some of it is still unsynced. */
export async function flushPendingSync() {
  await flushBeforeLeaving?.();
}

/** Stops journaling and writing (used before the account is deleted). */
export function cancelPendingSync() {
  stopEngine?.();
}

/**
 * Binds the sync engine to React: one engine per mounted app, its status in context. All decisions live
 * in lib/syncEngine.ts and lib/sync.ts so they can be tested without a browser.
 */
export function SyncProvider({ children }: { children: ReactNode }) {
  const t = useTranslations("sync");
  const [status, setStatus] = useState<SyncStatus>(IDLE);
  const [failedUntil, setFailedUntil] = useState(0);

  useEffect(() => {
    const engine = createSyncEngine({
      auth: (supabase?.auth ?? null) as unknown as Parameters<typeof createSyncEngine>[0]["auth"],
      onStatus: setStatus,
      onError: () => setFailedUntil(Date.now() + 6000),
    });
    const flush = () => engine.flush();
    const stop = () => engine.stop();
    flushBeforeLeaving = flush;
    stopEngine = stop;
    const handleErrorEvent = () => setFailedUntil(Date.now() + 6000);
    window.addEventListener(SYNC_ERROR_EVENT, handleErrorEvent);
    void engine.start();
    const timer = window.setInterval(() => setFailedUntil((until) => (until && until <= Date.now() ? 0 : until)), 1000);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(SYNC_ERROR_EVENT, handleErrorEvent);
      stop();
      if (flushBeforeLeaving === flush) flushBeforeLeaving = null;
      if (stopEngine === stop) stopEngine = null;
    };
  }, []);

  return (
    <AuthContext.Provider value={status}>
      {children}
      {supabase && failedUntil > Date.now() && status.phase !== "guest" && (
        <div role="status" className="pointer-events-none fixed bottom-20 left-1/2 z-50 w-[calc(100%-2rem)] max-w-[390px] -translate-x-1/2 rounded-2xl bg-output-soft px-4 py-3 text-center text-sm text-output-ink shadow-card">
          {t("failure")}
        </div>
      )}
    </AuthContext.Provider>
  );
}
