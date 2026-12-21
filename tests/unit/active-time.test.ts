import { describe, expect, it } from "vitest";
import { clockElapsed, clockMinutes, clockStarted, clockTick } from "@/lib/core/activeTime";

describe("active study time", () => {
  it("counts only the stretches while the page is visible", () => {
    // 08:00 start, visible for 5 min, hidden for 3 hours, visible again for 2 min
    let clock = clockStarted(Date.parse("2026-12-21T08:00:00Z"));
    clock = clockTick(clock, false, Date.parse("2026-12-21T08:05:00Z"));
    clock = clockTick(clock, true, Date.parse("2026-12-21T11:05:00Z"));
    const elapsed = clockElapsed(clock, Date.parse("2026-12-21T11:07:00Z"));
    expect(elapsed).toBe(7 * 60 * 1000);
    expect(clockMinutes(elapsed)).toBe(7);
  });

  it("ignores repeated visible signals without resetting the running stretch", () => {
    let clock = clockStarted(0);
    clock = clockTick(clock, true, 60_000);
    expect(clock.resumedAt).toBe(0);
    expect(clockElapsed(clock, 120_000)).toBe(120_000);
  });

  it("never reports negative time and finishes with at least one minute", () => {
    const clock = clockTick(clockStarted(1000), false, 500);
    expect(clockElapsed(clock, 0)).toBe(0);
    expect(clockMinutes(0)).toBe(1);
    expect(clockMinutes(10 * 60 * 1000 + 40_000)).toBe(11);
  });
});
