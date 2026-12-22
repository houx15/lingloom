"use client";
import { useApp, type AppState } from "./store";
import {
  confirmedState,
  changedSyncSlices,
  commitReconciliation,
  freshGuest,
  journalFor,
  needsSnapshot,
  outboxCount,
  planPush,
  planReconciliation,
  plannedLogs,
  pushOutbox,
  recordJournal,
  reportSyncError,
  type PushOutcome,
  type SyncState,
} from "./sync";
import { saveOwnerSnapshot } from "./ownerSnapshot";

export type SyncPhase =
  /** Local state is still loading from storage: nothing is applied or sent. */
  | "hydrating"
  /** No account session; the guest dataset is in use. */
  | "guest"
  /** A session exists but its data has not been reconciled with this device yet. */
  | "connecting"
  /** The cloud could not be reached; edits are journaled and wait. */
  | "offline"
  /** Reconciled; the journal is pushed as it fills. */
  | "ready";

export type SyncStatus = { phase: SyncPhase; email: string | null; unsynced: number; syncing: boolean };

type SessionUser = { id: string; email?: string };
export type AuthLike = {
  getSession(): Promise<{ data: { session: { user: SessionUser } | null }; error: { message: string } | null }>;
  onAuthStateChange(callback: (event: string, session: { user: SessionUser } | null) => void): { data: { subscription: { unsubscribe(): void } } };
};

const RETRY_DELAYS_MS = [5_000, 15_000, 30_000, 60_000, 120_000, 300_000];

/**
 * The sync engine: plain logic with no React, so it can be driven by tests in any order of events.
 *
 * Gates, in order:
 * 1. Hydration. Until the store has finished loading from storage nothing is journaled, pulled, applied
 *    or written. Edits cannot happen earlier (the UI shows a skeleton), and the engine refuses to act.
 * 2. Identity. A cloud result is applied only if the session, the dataset on screen and the generation
 *    counter are still the ones the request was made for; otherwise the result is dropped.
 * 3. Reconciliation. Nothing is written before the first successful pull of the session, so a write can
 *    never be based on a dataset the cloud has not been merged into. Edits made meanwhile are journaled
 *    from the first moment and win their records in that merge.
 */
export function createSyncEngine(options: { auth: AuthLike | null; onStatus: (status: SyncStatus) => void; onError?: () => void }) {
  const { auth, onStatus, onError } = options;
  let phase: SyncPhase = "hydrating";
  let sessionUser: string | null = null;
  let sessionEmail: string | null = null;
  let reconciledFor: string | null = null;
  let generation = 0;
  let authEvent = 0;
  let inFlight: { user: string; promise: Promise<void> } | null = null;
  let applying = false;
  let hydrated = false;
  let stopped = false;
  let running = false;
  let flushPromise: Promise<void> | null = null;
  let failures = 0;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let unsubscribeStore: (() => void) | null = null;
  let unsubscribeAuth: (() => void) | null = null;

  const publish = () => {
    const state = useApp.getState();
    const unsynced = phase === "guest" || phase === "hydrating" ? 0 : outboxCount(journalFor(state.outbox, state.ownerId));
    onStatus({ phase, email: sessionEmail, unsynced, syncing: running });
  };
  const withApplying = <T,>(fn: () => T): T => {
    applying = true;
    try { return fn(); } finally { applying = false; }
  };
  /** Replaces one owner's journal; an empty journal is removed, so "nothing pending" reads as absent. */
  const setJournal = (owner: string, journal: SyncState["outbox"][string] | undefined) => {
    const current = useApp.getState().outbox;
    const next = { ...current };
    if (journal && outboxCount(journal) > 0) next[owner] = journal;
    else delete next[owner];
    withApplying(() => useApp.setState({ outbox: next }));
  };
  const clearTimers = () => {
    clearTimeout(debounce);
    clearTimeout(retry);
    debounce = retry = undefined;
  };

  /** Journaled from the first moment an owner's dataset exists, whatever the phase is. */
  function record(state: SyncState, previous: SyncState) {
    if (applying || !hydrated || state.ownerId === null) return;
    const slices = changedSyncSlices(previous, state);
    if (!slices.size) return;
    const owner = state.ownerId;
    setJournal(owner, recordJournal(journalFor(state.outbox, owner), previous, state, slices));
    publish();
    scheduleFlush();
  }

  function scheduleFlush() {
    if (phase !== "ready") return;
    clearTimeout(debounce);
    debounce = setTimeout(() => { void flush(); }, 800);
  }

  function scheduleRetry() {
    const delay = RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length - 1)]!;
    failures += 1;
    clearTimeout(retry);
    retry = setTimeout(() => { void retryNow(); }, delay);
  }

  /** A foregrounded device needs to see another device's work even with an empty journal. */
  async function retryNow(): Promise<void> {
    if (stopped) return;
    const id = sessionUser;
    if (!id) return;
    if (flushPromise) await flushPromise;
    if (!stopped && sessionUser === id) await ensureReconciled(id);
  }

  /** One reconciliation per user at a time; a result is applied only to the identity it was made for. */
  function ensureReconciled(userId: string): Promise<void> {
    if (inFlight?.user === userId) return inFlight.promise;
    clearTimeout(debounce);
    const gen = generation;
    phase = "connecting";
    publish();
    const ticket: { user: string; promise: Promise<void> } = { user: userId, promise: Promise.resolve() };
    ticket.promise = (async () => {
      try {
        const plan = await planReconciliation(userId);
        if (stopped || gen !== generation || sessionUser !== userId) return;
        try {
          commitReconciliation(plan, (partial) => withApplying(() => useApp.setState(partial)));
        } catch (error) {
          // The previous account's unsynced work could not be kept: nothing was changed; try again later.
          reportSyncError(error);
          phase = "connecting";
          publish();
          onError?.();
          scheduleRetry();
          return;
        }
        reconciledFor = userId;
        failures = 0;
        phase = "ready";
        publish();
        await flush();
      } catch (error) {
        if (stopped || gen !== generation) return;
        reportSyncError(error);
        // The cloud did not answer. This account's own data keeps working and every edit is journaled;
        // guest or another account's data stays untouched until the pull succeeds.
        phase = useApp.getState().ownerId === userId ? "offline" : "connecting";
        publish();
        onError?.();
        scheduleRetry();
      } finally {
        if (inFlight === ticket) inFlight = null;
      }
    })();
    inFlight = ticket;
    return ticket.promise;
  }

  /** Writes the journal. Only after a successful pull, for the reconciled account, while it is still current. */
  function flush(): Promise<void> {
    const id = sessionUser;
    if (flushPromise) return flushPromise;
    if (stopped || !hydrated || !id || phase !== "ready" || reconciledFor !== id || useApp.getState().ownerId !== id) return Promise.resolve();
    flushPromise = (async () => {
      const gen = generation;
      running = true;
      publish();
      try {
        for (let round = 0; round < 5; round++) {
          let state = useApp.getState();
          if (stopped || gen !== generation || state.ownerId !== id || reconciledFor !== id) break;
          const journal = journalFor(state.outbox, id);
          const logs = plannedLogs(journal);
          const active = () => !stopped && gen === generation && useApp.getState().ownerId === id && reconciledFor === id;
          const outcome: PushOutcome = await pushOutbox(id, planPush(id, state, journal), logs, active);
          if (!active()) break;
          state = useApp.getState();
          withApplying(() => useApp.setState(confirmedState(id, state, outcome)));
          publish();
          if (outcome.failed.length) {
            onError?.();
            scheduleRetry();
            return;
          }
          failures = 0;
          if (!outboxCount(useApp.getState().outbox[id])) break;
          if (round === 4) scheduleRetry();
        }
      } catch (error) {
        if (!stopped) {
          reportSyncError(error);
          onError?.();
          scheduleRetry();
        }
      } finally {
        running = false;
        flushPromise = null;
        if (!stopped) {
          publish();
          if (gen !== generation && phase === "ready") scheduleFlush();
        }
      }
    })();
    return flushPromise;
  }

  /**
   * Sign-out. A guest dataset is left exactly as it is. An account's dataset is kept under that account
   * (data, paused session, generated texts and its journal) and the device shows a fresh guest dataset;
   * if the copy cannot be saved, the dataset stays on screen rather than losing unsynced work.
   */
  function signedOut() {
    generation += 1;
    clearTimers();
    inFlight = null;
    reconciledFor = null;
    sessionUser = null;
    sessionEmail = null;
    if (!hydrated) { phase = "guest"; publish(); return; }
    const state = useApp.getState();
    if (state.ownerId !== null) {
      if (needsSnapshot(state) && !saveOwnerSnapshot(state.ownerId, state)) {
        phase = "offline";
        publish();
        return;
      }
      withApplying(() => useApp.setState(freshGuest(state)));
    }
    phase = "guest";
    publish();
  }

  function sessionChanged(id: string | null, email: string | null) {
    if (stopped) return;
    if (id === null) { signedOut(); return; }
    if (id === sessionUser && (reconciledFor === id || inFlight?.user === id)) { sessionEmail = email; publish(); return; }
    if (id !== sessionUser) generation += 1;
    sessionUser = id;
    sessionEmail = email;
    failures = 0;
    clearTimeout(retry);
    void ensureReconciled(id);
  }

  function waitForHydration(): Promise<void> {
    // Without any storage there is nothing to load from, so nothing can arrive late (zustand then
    // exposes no persist API at all); with one, the gate opens only when loading has finished.
    const persist = useApp.persist as typeof useApp.persist | undefined;
    if (!persist || persist.hasHydrated() || !persist.getOptions().storage) return Promise.resolve();
    return new Promise((resolve) => {
      const unsubscribe = persist.onFinishHydration(() => { unsubscribe(); resolve(); });
    });
  }

  // In a browser the engine also retries when the network or the page comes back; outside one there is nothing to listen to.
  const inBrowser = typeof window !== "undefined";
  const whenBack = () => { void retryNow(); };
  const whenShown = (event: PageTransitionEvent) => { if (event.persisted) whenBack(); };
  const whenVisible = () => { if (document.visibilityState === "visible") whenBack(); };
  const whenLeaving = () => { void flush(); };

  async function start() {
    await waitForHydration();
    if (stopped) return;
    hydrated = true;
    unsubscribeStore = useApp.subscribe((state, previous) => record(state, previous));
    if (inBrowser) {
      window.addEventListener("online", whenBack);
      window.addEventListener("pageshow", whenShown);
      window.addEventListener("pagehide", whenLeaving);
      document.addEventListener("visibilitychange", whenVisible);
    }
    if (!auth) { phase = useApp.getState().ownerId ? "offline" : "guest"; publish(); return; }
    const { data, error } = await auth.getSession();
    if (stopped) return;
    if (error) reportSyncError(error);
    sessionUser = data.session?.user.id ?? null;
    sessionEmail = data.session?.user.email ?? null;
    const { data: { subscription } } = auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        authEvent += 1;
        sessionChanged(null, null);
      } else if (session && (event === "SIGNED_IN" || event === "INITIAL_SESSION")) {
        const scheduled = ++authEvent;
        setTimeout(() => { if (scheduled === authEvent) sessionChanged(session.user.id, session.user.email ?? null); }, 0);
      }
    });
    unsubscribeAuth = () => subscription.unsubscribe();
    if (sessionUser) void ensureReconciled(sessionUser);
    else {
      // No session but an account's dataset on screen (the browser dropped the session, or the copy could
      // not be kept at sign-out): the data stays, edits are journaled for that account, nothing is written
      // until it is signed in again.
      phase = useApp.getState().ownerId === null ? "guest" : "offline";
      publish();
    }
  }

  function stop() {
    stopped = true;
    generation += 1;
    clearTimers();
    unsubscribeStore?.();
    unsubscribeAuth?.();
    if (inBrowser) {
      window.removeEventListener("online", whenBack);
      window.removeEventListener("pageshow", whenShown);
      window.removeEventListener("pagehide", whenLeaving);
      document.removeEventListener("visibilitychange", whenVisible);
    }
  }

  return {
    start,
    stop,
    flush,
    retryNow,
    /** Lets a caller that is about to sign out or delete the account wait for pending writes. */
    flushBeforeLeaving: () => flush(),
    /** Resolves once no reconciliation or write is in flight (a debounce or retry timer may still be pending). */
    idle: async () => {
      for (let guard = 0; guard < 50; guard++) {
        const pending = [inFlight?.promise, flushPromise].filter((item): item is Promise<void> => Boolean(item));
        if (!pending.length) return;
        await Promise.allSettled(pending);
      }
    },
    status: (): SyncStatus => {
      const state = useApp.getState();
      return { phase, email: sessionEmail, unsynced: phase === "guest" || phase === "hydrating" ? 0 : outboxCount(journalFor(state.outbox, state.ownerId)), syncing: running };
    },
  };
}

export type SyncEngine = ReturnType<typeof createSyncEngine>;
export type { AppState, PushOutcome };
