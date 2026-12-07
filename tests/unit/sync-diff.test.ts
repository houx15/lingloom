import { describe, expect, it } from "vitest";
import { useApp } from "@/lib/store";
import { diffRowsByKey, wordRows, type SyncState } from "@/lib/sync";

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
