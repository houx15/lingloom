"use client";
import { useEffect, useState } from "react";

/**
 * The current time, re-read whenever the day could have changed while the page stayed open:
 * at local midnight, when the page comes back to the foreground, and when the network returns.
 * Everything that depends on "today" (stats, streaks, due counts) derives its date from this.
 */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      setNow(new Date());
      schedule();
    };
    const schedule = () => {
      if (timer) clearTimeout(timer);
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 0);
      timer = setTimeout(refresh, Math.max(1000, midnight.getTime() - Date.now() + 1000));
    };
    const whenVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", whenVisible);
    window.addEventListener("pageshow", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    schedule();
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", whenVisible);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, []);
  return now;
}
