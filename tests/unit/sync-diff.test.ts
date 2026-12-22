import { describe, expect, it } from "vitest";
import { useApp } from "@/lib/store";
import { acknowledge, localIsNewerCard, planPush, recordJournal, diffRowsByKey, wordRows, type SyncState } from "@/lib/sync";

describe("sync row diff", () => {
  it("upserts only added or serialized-changed rows and removes missing keys", () => {
    const previous = [
      { id: "same", value: 1 },
      { id: "changed", value: 1 },
      { id: "removed", value: 3 },
    ];
    const current = [
      { id: "same", value: 1 },
      { id: "changed", value: 2 },
      { id: "added", value: 4 },
    ];

    expect(diffRowsByKey(current, previous, (row) => row.id)).toEqual({
      upsert: [current[1], current[2]],
      removed: ["removed"],
    });
  });

  it("includes every current row for an explicit full push", () => {
    const rows = [{ id: "same", value: 1 }];
    expect(diffRowsByKey(rows, rows, (row) => row.id, true)).toEqual({ upsert: rows, removed: [] });
  });

  it("syncs generated status against the UUID custom-word row", () => {
    const customId = "2cc0a4c4-80fb-4c2e-87c2-11e86843a2f5";
    const state: SyncState = {
      ...useApp.getState(),
      wordStatus: {
        "ja:手帳": "learning",
        "ja:kissaten": "mastered",
      },
      customWords: [{
        id: customId,
        sourceWordId: "手帳",
        lang: "ja" as const,
        s: "手帳",
        lemma: "手帳",
        addedAt: 1,
      }],
    };
    expect(wordRows("user", state)).toEqual([
      {
        user_id: "user",
        language: "ja",
        word_id: customId,
        status: "learning",
        marked_known: false,
        lapses: 0,
        source_text_id: null,
        source_idx: null,
      },
      {
        user_id: "user",
        language: "ja",
        word_id: "kissaten",
        status: "mastered",
        marked_known: true,
        lapses: 0,
        source_text_id: null,
        source_idx: null,
      },
    ]);
  });
});

describe("version ordering", () => {
  it("advances journal stamps across same-ms changes, clock rollback and remove/re-add", () => {
    const a = { ...useApp.getState(), wordStatus: {} };
    const b = { ...a, wordStatus: { "ja:one": "learning" as const } };
    const c = { ...b, wordStatus: { "ja:one": "mastered" as const } };
    const first = recordJournal({}, a, b, ["wordStatus"], 123);
    const second = recordJournal(first, b, c, ["wordStatus"], 123);
    const removal = recordJournal(second, c, a, ["wordStatus"], 30);
    const latest = recordJournal(removal, a, b, ["wordStatus"], 20);
    const ack = { pushed: planPush("owner", b, first), logsPushed: null, failed: [] };
    expect(acknowledge(second, ack).wordStatus?.upsert[0].rev).toBe(124);
    expect(acknowledge(latest, ack).wordStatus?.upsert[0].rev).toBe(126);
  });

  it("orders ratings by observed depth, revision, timestamp and ASCII device, keeping exact ties", () => {
    const row = (reps: number, rev: number, dev: string, at = 1000) =>
      ({ fsrs_state: { reps, last_review: new Date(at).toISOString() }, payload: { rev, dev } });
    const sequence = [
      { fsrs_state: { reps: 50, last_review: null } },
      row(4, 2000, "z", 2000), row(5, 15, "z"), row(5, 16, "a", 900), row(5, 16, "a"), row(5, 16, "z"),
    ];
    sequence.forEach((a, i) => sequence.forEach((b, j) => expect(localIsNewerCard(a, b)).toBe(i > j)));
  });
});
