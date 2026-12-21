import { useApp } from "./store";

/**
 * Resolves once the cloud data for this user has been reconciled into the local store, or after
 * `timeoutMs` when the cloud cannot be reached (the caller then goes by what is on the device).
 */
export function syncedOrTimedOut(userId: string, timeoutMs = 10_000): Promise<boolean> {
  if (useApp.getState().ownerId === userId) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = () => useApp.getState().ownerId === userId;
    const timer = setTimeout(() => { unsubscribe(); resolve(done()); }, timeoutMs);
    const unsubscribe = useApp.subscribe(() => {
      if (!done()) return;
      clearTimeout(timer);
      unsubscribe();
      resolve(true);
    });
  });
}
