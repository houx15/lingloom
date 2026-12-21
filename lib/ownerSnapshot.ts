import type { Outbox } from "./store";

/**
 * A safety copy of everything that was on this device for one owner (or "guest"), taken right before
 * that data is replaced by a sign-in or a sign-out. The normal merge keeps progress anyway; this is
 * the fallback for the case nobody has thought of.
 */
export type SavedOwner = { at: number; state: Record<string, unknown>; outbox: Outbox };
type StorageLike = Pick<Storage, "getItem" | "setItem">;

const KEY = "lingloom-owner-snapshots";
const MAX_SAVED = 6;
const memory = new Map<string, string>();
const memoryStorage: StorageLike = {
  getItem: (name) => memory.get(name) ?? null,
  setItem: (name, value) => { memory.set(name, value); },
};
const storageFor = (storage?: StorageLike): StorageLike =>
  storage ?? (typeof localStorage !== "undefined" ? localStorage : memoryStorage);

function readAll(storage: StorageLike): Record<string, SavedOwner> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? parsed as Record<string, SavedOwner> : {};
  } catch {
    return {};
  }
}

/** True when there is anything worth keeping: settings alone are not. */
export function hasProgress(state: Record<string, unknown>, outbox: Outbox): boolean {
  const count = (key: string) => {
    const value = state[key];
    if (Array.isArray(value)) return value.length;
    if (value && typeof value === "object") return Object.keys(value).length;
    return 0;
  };
  return Boolean(outbox && Object.keys(outbox).length)
    || ["library", "cards", "customWords", "doneByDate", "wordStatus", "generatedTexts"].some((key) => count(key) > 0);
}

export function saveOwnerSnapshot(owner: string, state: { outbox: Outbox } & Record<string, unknown>, storage?: StorageLike): boolean {
  const target = storageFor(storage);
  const plain = Object.fromEntries(Object.entries(state).filter(([, value]) => typeof value !== "function"));
  if (!owner || !hasProgress(plain, state.outbox)) return false;
  const all = readAll(target);
  all[owner] = { at: Date.now(), state: plain, outbox: state.outbox };
  for (const key of Object.keys(all).slice(0, Math.max(0, Object.keys(all).length - MAX_SAVED))) delete all[key];
  try {
    target.setItem(KEY, JSON.stringify(all));
    return true;
  } catch {
    return false;
  }
}

export function loadOwnerSnapshot(owner: string, storage?: StorageLike): SavedOwner | null {
  const saved = readAll(storageFor(storage))[owner];
  return saved && saved.state && typeof saved.state === "object" ? saved : null;
}

export function clearOwnerSnapshots(storage?: StorageLike): void {
  storageFor(storage).setItem(KEY, "{}");
}
