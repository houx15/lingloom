import { supabase } from "./supabase";
import type { JournalEntry } from "./store";
import type { PlannedRow, PushPart } from "./sync";

type Row = Record<string, unknown>;

const tables = {
  cards: { table: "user_cards", keys: ["language", "word_id", "card_type"] },
  langs: { table: "user_languages", keys: ["language"] },
  wordStatus: { table: "user_words", keys: ["language", "word_id"] },
  doneByDate: { table: "daily_activity", keys: ["date", "language"] },
};
export type ProgressSlice = keyof typeof tables;
export const isProgress = (slice: string): slice is ProgressSlice => Object.hasOwn(tables, slice);

const integer = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;

// Keep this tuple in lockstep with public.card_version in the migration. Ratings
// advance reps even if a phone's wall clock goes backwards. Legacy rows have no
// payload. FSRS serializes last_review as a UTC ISO string with millisecond precision.
export function cardStamp(row: Row) {
  const state = (row.fsrs_state ?? {}) as Row;
  const payload = (row.payload ?? {}) as Row;
  const raw = state.last_review;
  const iso = raw instanceof Date ? raw.toJSON() ?? "" : String(raw ?? "");
  const time = Date.parse(iso);
  const valid = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/.test(iso) &&
    Number.isFinite(time) && new Date(time).toISOString().slice(0, 19) === iso.slice(0, 19) && !iso.startsWith("0000");
  const dev = typeof payload.dev === "string" && /^[A-Za-z0-9_-]*$/.test(payload.dev) ? payload.dev : "";
  return [valid ? 1 : 0, integer(state.reps), integer(payload.rev) || (valid ? time : 0), valid ? time : 0, dev] as const;
}

export function localIsNewerCard(local: Row, remote: Row): boolean {
  const a = cardStamp(local);
  const b = cardStamp(remote);
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return false;
}

const counts = ["minutes", "sessions", "new_words", "reviews", "reviews_ok"];
const kinds = (row: Row) => Array.isArray(row.kinds) ? row.kinds as string[] : [];
const rank = (status: unknown) => ["new", "learning", "mastered"].indexOf(String(status));

/** Merge only writable fields. With a base, an unchanged preference follows the cloud. */
export function mergeProgress(slice: ProgressSlice, remote: Row, mine: Row, base?: Row): Row {
  if (slice === "cards") return localIsNewerCard(mine, remote) ? mine : remote;
  if (slice === "langs") {
    const merged = { ...mine, theme_no: Math.max(Number(remote.theme_no), Number(mine.theme_no)) } as Row;
    for (const field of ["mode", "daily_new_limit", "accent_pref"]) {
      if (base && base[field] === mine[field]) merged[field] = remote[field];
    }
    return merged;
  }
  if (slice === "wordStatus") {
    // An explicit unbookmark/reset may lower the status the learner actually saw.
    // A stale "learning" edit must never undo mastery acquired elsewhere.
    if (base?.status !== remote.status && rank(remote.status) > rank(mine.status)) return remote;
    return { ...mine, lapses: Math.max(Number(remote.lapses ?? 0), Number(mine.lapses ?? 0)),
      source_text_id: remote.source_text_id ?? null, source_idx: remote.source_idx ?? null };
  }
  const merged = { ...mine };
  for (const field of counts) merged[field] = Math.max(Number(remote[field] ?? 0), Number(mine[field] ?? 0));
  merged.kinds = [...new Set([...kinds(remote), ...kinds(mine)])];
  return merged;
}

/** Read a complete, stable key order even beyond PostgREST's per-request row cap. */
export async function readRows(userId: string, table: string, keys: string[], savedOnly = false, match?: Row): Promise<Row[]> {
  const rows: Row[] = [];
  for (;;) {
    let query = supabase!.from(table).select("*", { count: "exact" }).eq("user_id", userId);
    if (match) for (const key of keys) query = query.eq(key, match[key]);
    if (savedOnly) query = query.not("saved_at", "is", null);
    for (const key of keys) query = query.order(key);
    const { data, error, count } = await query.range(rows.length, rows.length + 499);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data?.length || (count == null || !Number.isFinite(count) ? data.length < 500 : rows.length >= count)) return rows;
  }
}

export const readProgress = (userId: string, slice: ProgressSlice) => readRows(userId, tables[slice].table, tables[slice].keys);

export type Confirmation = { slice: ProgressSlice; item: JournalEntry; winner: Row | null; kind: "upsert" | "remove" };

/**
 * Compare and swap using the fetched row version, even before the trigger is
 * installed. A zero-row response means another device won the race. Re-read
 * before retrying. Only server-returned rows can confirm a successful write.
 */
export async function pushProgress(
  userId: string, slice: ProgressSlice, part: PushPart,
  isCurrent: (entry: JournalEntry, kind: "upsert" | "remove") => boolean,
) {
  const { table, keys } = tables[slice];
  const keyOf = (row: Row) => keys.map((key) => row[key]).join(":");
  // A single rating should only read the affected record. Keep one paginated
  // scan for batches and removals, which may have no original row.
  const match = part.upsert.length === 1 && !part.remove.length ? part.upsert[0]?.row : undefined;
  const remote = new Map((await readRows(userId, table, keys, false, match)).map((row) => [keyOf(row), row]));
  const confirmed: Confirmation[] = [];
  const additions: PlannedRow[] = [];
  const changed = async (item: JournalEntry, kind: "upsert" | "remove") => {
    if (!isCurrent(item, kind)) return;
    const old = remote.get(item.key);
    if (!old) {
      if (kind === "upsert") additions.push(item as PlannedRow);
      else confirmed.push({ slice, item, kind, winner: null });
      return;
    }
    const deleting = kind === "remove";
    // There is no card, language or activity delete action. Missing local
    // state (including old journals) is never authority to delete progress.
    const canDelete = slice === "wordStatus" && item.base?.status === old.status;
    const merged = deleting ? null : mergeProgress(slice, old, item.row!, item.base);
    if (deleting ? !canDelete : merged === old || sameFields(merged!, old)) {
      confirmed.push({ slice, item, kind, winner: old });
      return;
    }
    const update = supabase!.from(table);
    let query = (deleting ? update.delete() : update.update(merged!)).eq("user_id", userId);
    for (const key of keys) query = query.eq(key, old[key]);
    if (slice === "cards" || slice === "wordStatus") {
      // Both tables have a BEFORE UPDATE touch trigger and a NOT NULL stamp.
      query = query.eq("updated_at", old.updated_at);
    } else if (slice === "langs") {
      for (const key of ["theme_no", "mode", "daily_new_limit"]) query = query.eq(key, old[key]);
      query = old.accent_pref == null ? query.is("accent_pref", null) : query.eq("accent_pref", old.accent_pref);
    } else {
      for (const key of counts) query = query.eq(key, old[key]);
      query = query.eq("kinds", "{" + kinds(old).join(",") + "}");
    }
    const { data, error } = await query.select();
    if (error) throw error;
    if (data?.length === 1) confirmed.push({ slice, item, kind, winner: deleting ? null : data[0] });
  };
  // Bound parallel PATCHes during a large offline replay.
  for (const kind of ["upsert", "remove"] as const) {
    for (let i = 0; i < part[kind].length; i += 6) {
      await Promise.all(part[kind].slice(i, i + 6).map((item) => changed(item, kind)));
    }
  }
  const insert = additions.filter((entry) => isCurrent(entry, "upsert"));
  for (let i = 0; i < insert.length; i += 200) {
    const batch = insert.slice(i, i + 200).filter((entry) => isCurrent(entry, "upsert"));
    if (!batch.length) continue;
    const { data, error } = await supabase!.from(table)
      .upsert(batch.map((item) => item.row), { onConflict: ["user_id", ...keys].join(","), ignoreDuplicates: true }).select();
    if (error) throw error;
    const inserted = new Map((data ?? []).map((row) => [keyOf(row), row]));
    for (const item of batch) {
      const winner = inserted.get(item.key);
      if (winner) confirmed.push({ slice, item, kind: "upsert", winner });
    }
  }
  return confirmed;
}

// The server adds ids, timestamps and defaults, none of which is an edit.
export const sameFields = (mine: Row, remote: Row) =>
  Object.keys(mine).every((key) => JSON.stringify(mine[key]) === JSON.stringify(remote[key]));
