"use client";
import { Lightbulb, X } from "lucide-react";
import { useApp } from "@/lib/store";

/** §11.5 rule 7 — at most one tip on first use of a screen. */
export function Tip({ id, children }: { id: string; children: string }) {
  const seen = useApp((s) => s.tipsSeen[id]);
  const seeTip = useApp((s) => s.seeTip);
  if (seen) return null;
  return (
    <div className="mb-3 flex animate-rise items-start gap-2 rounded-2xl bg-output-soft p-3 text-[13px] text-output-ink">
      <Lightbulb size={16} className="mt-0.5 shrink-0" />
      <p className="flex-1">{children}</p>
      <button aria-label="dismiss" onClick={() => seeTip(id)} className="-m-2 flex h-9 w-9 shrink-0 items-center justify-center">
        <X size={14} />
      </button>
    </div>
  );
}
