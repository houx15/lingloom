// An in-memory localStorage, so the store, the sync engine and the owner snapshots behave in tests as
// they do in a browser (zustand's persist exposes its API only when a storage exists).
const memory = new Map<string, string>();
const storage: Storage = {
  get length() { return memory.size; },
  clear: () => memory.clear(),
  getItem: (key: string) => memory.get(key) ?? null,
  key: (index: number) => [...memory.keys()][index] ?? null,
  removeItem: (key: string) => { memory.delete(key); },
  setItem: (key: string, value: string) => { memory.set(key, String(value)); },
};
Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true, writable: true });
