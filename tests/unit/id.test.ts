import { describe, expect, it } from "vitest";
import { newId } from "@/lib/id";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe("ids without a secure context", () => {
  it("uses crypto.randomUUID when the browser offers it", () => {
    expect(newId({ randomUUID: () => "11111111-1111-4111-8111-111111111111", getRandomValues: () => { throw new Error("unused"); } })).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("builds a valid version 4 uuid from getRandomValues on plain HTTP", () => {
    const ids = new Set(Array.from({ length: 50 }, () => newId({ getRandomValues: (array: Uint8Array) => globalThis.crypto.getRandomValues(array) })));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(UUID);
  });

  it("still produces well-shaped unique ids with no Web Crypto at all", () => {
    const ids = new Set(Array.from({ length: 50 }, () => newId(undefined)));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(UUID);
  });
});
