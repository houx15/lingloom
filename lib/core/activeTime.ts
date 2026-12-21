export type ActiveClock = { activeMs: number; resumedAt: number | null };

/** Study time counts only while the page is visible, so a locked phone or a backgrounded tab is not counted. */
export function clockStarted(now: number): ActiveClock {
  return { activeMs: 0, resumedAt: now };
}

export function clockTick(clock: ActiveClock, visible: boolean, now: number): ActiveClock {
  if (visible) return clock.resumedAt === null ? { activeMs: clock.activeMs, resumedAt: now } : clock;
  return { activeMs: clockElapsed(clock, now), resumedAt: null };
}

export function clockElapsed(clock: ActiveClock, now: number): number {
  return Math.max(0, clock.activeMs + (clock.resumedAt === null ? 0 : now - clock.resumedAt));
}

/** Whole minutes, never below one for a finished session. */
export function clockMinutes(elapsedMs: number): number {
  return Math.max(1, Math.round(elapsedMs / 60000));
}
