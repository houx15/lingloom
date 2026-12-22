import type { Outbox, OutboxMap } from "./store";

/**
 * A safety copy of everything that was on this device for one owner (or "guest"), taken right before
 * that data is replaced by a sign-in or a sign-out. The normal merge keeps progress anyway; this is
 * the fallback for the case nobody has thought of.
 */
type StorageLike = Pick<Storage, "getItem" | "setItem">;

/** Everything the device holds for one owner: its data, its device-only texts and paused session, and its journal. */
export type SavedOwner = { at: number; state: Record<string, unknown>; outbox: Outbox };

const KEY = "lingloom-owner-snapshots";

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

/** True when there is anything the cloud does not have yet: unsynced changes, a paused session, generated texts. */
export function hasProgress(state: Record<string, unknown>, outbox: Outbox): boolean {
  const count = (key: string) => {
    const value = state[key];
    if (Array.isArray(value)) return value.length;
    if (value && typeof value === "object") return Object.keys(value).length;
    return 0;
  };
  return state.legacyUnjournaled === true || Boolean(outbox && Object.keys(outbox).length) || state.session != null
    || ["generatedTexts"].some((key) => count(key) > 0);
}

/**
 * Keeps a copy of what this device holds for `owner`. Returns false when nothing needed saving or when
 * storage refused it; callers must not discard the live copy in the second case.
 */
export function saveOwnerSnapshot(
  owner: string,
  state: { outbox: OutboxMap; session?: unknown } & Record<string, unknown>,
  storage?: StorageLike,
  { force = false }: { force?: boolean } = {},
): boolean {
  const target = storageFor(storage);
  const journal = state.outbox?.[owner] ?? {};
  // Without `force` a copy is only worth keeping when it holds something the cloud does not have.
  if (!owner || (!force && !hasProgress(state, journal))) return false;
  const plain = Object.fromEntries(Object.entries(state).filter(([key, value]) => typeof value !== "function" && key !== "outbox"));
  const all = readAll(target);
  all[owner] = { at: Date.now(), state: plain, outbox: journal };
  // Never evict another owner's unconfirmed work to make room for this owner.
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

/** Once persisted in the active store, a sign-out copy must never be replayed again. */
export function consumeOwnerSnapshot(owner: string, storage?: StorageLike): void {
  const target = storageFor(storage);
  const all = readAll(target);
  if (!all[owner]) return;
  delete all[owner];
  target.setItem(KEY, JSON.stringify(all));
}

export function clearOwnerSnapshots(storage?: StorageLike): void {
  storageFor(storage).setItem(KEY, "{}");
}
