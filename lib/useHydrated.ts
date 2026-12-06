"use client";
import { useEffect, useState } from "react";
import { useApp } from "./store";

export function useHydrated() {
  const [h, setH] = useState(false);
  useEffect(() => {
    if (useApp.persist.hasHydrated()) setH(true);
    return useApp.persist.onFinishHydration(() => setH(true));
  }, []);
  return h;
}
