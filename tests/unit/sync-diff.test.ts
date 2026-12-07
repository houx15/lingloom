import { describe, expect, it } from "vitest";
import { diffRowsByKey } from "@/lib/sync";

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
});
