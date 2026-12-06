import { describe, expect, it } from "vitest";
import { shouldResetLocal } from "@/lib/syncPolicy";

describe("local sync reset policy", () => {
  it("resets local state for a different owner", () => {
    expect(shouldResetLocal("owner-a", "owner-b", true)).toBe(true);
  });

  it("resets guest state when there is no login intent", () => {
    expect(shouldResetLocal(null, "owner-a", false)).toBe(true);
  });

  it("keeps guest state for a login-intent migration", () => {
    expect(shouldResetLocal(null, "owner-a", true)).toBe(false);
  });

  it("keeps local-only state when the same owner reloads", () => {
    expect(shouldResetLocal("owner-a", "owner-a", false)).toBe(false);
  });
});
