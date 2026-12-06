"use client";
import clsx from "clsx";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { X } from "lucide-react";

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "soft"; tone?: "ink" | "vocab" | "grammar" | "sound" | "output"; block?: boolean };

const toneBg: Record<string, string> = {
  ink: "bg-ink text-surface",
  vocab: "bg-vocab-ink text-surface",
  grammar: "bg-grammar-ink text-surface",
  sound: "bg-sound-ink text-surface",
  output: "bg-output-ink text-surface",
};

export function Button({ variant = "primary", tone = "ink", block, className, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      className={clsx(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl px-5 text-[15px] font-semibold transition active:scale-[0.98] disabled:opacity-40",
        variant === "primary" && toneBg[tone],
        variant === "primary" && "min-h-13 shadow-card",
        variant === "secondary" && "border border-line bg-surface text-ink",
        variant === "soft" && "bg-surface-2 text-ink",
        variant === "ghost" && "text-ink-2",
        block && "w-full",
        className,
      )}
    />
  );
}

export function Card({ className, children, tone, onClick }: { className?: string; children: ReactNode; tone?: "vocab" | "grammar" | "sound" | "output"; onClick?: () => void }) {
  const toneCls = tone ? { vocab: "bg-vocab-soft", grammar: "bg-grammar-soft", sound: "bg-sound-soft", output: "bg-output-soft" }[tone] : "bg-surface";
  return (
    <div onClick={onClick} className={clsx("rounded-card p-4 shadow-card", toneCls, onClick && "cursor-pointer active:scale-[0.99] transition", className)}>
      {children}
    </div>
  );
}

export function Chip({ children, active, onClick, className }: { children: ReactNode; active?: boolean; onClick?: () => void; className?: string }) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        "inline-flex min-h-9 items-center gap-1.5 rounded-chip border px-3.5 text-sm transition",
        active ? "border-ink bg-ink text-surface" : "border-line bg-surface text-ink-2",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Pill({ children, tone = "ink", className }: { children: ReactNode; tone?: "vocab" | "grammar" | "sound" | "output" | "ink" | "ja" | "es" | "fr"; className?: string }) {
  const map: Record<string, string> = {
    vocab: "bg-vocab-soft text-vocab-ink",
    grammar: "bg-grammar-soft text-grammar-ink",
    sound: "bg-sound-soft text-sound-ink",
    output: "bg-output-soft text-output-ink",
    ink: "bg-surface-2 text-ink-2",
    ja: "bg-ja-soft text-ink",
    es: "bg-es-soft text-ink",
    fr: "bg-fr-soft text-ink",
  };
  return <span className={clsx("inline-flex items-center gap-1 rounded-chip px-2.5 py-0.5 text-xs font-medium", map[tone], className)}>{children}</span>;
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className="flex min-h-11 items-center">
      <span className={clsx("relative h-7 w-12 rounded-full transition", checked ? "bg-vocab-ink" : "bg-line")}>
        <span className={clsx("absolute top-1 h-5 w-5 rounded-full bg-surface shadow transition", checked ? "left-6" : "left-1")} />
      </span>
    </button>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-2xl bg-surface-2 p-1">
      {options.map((o) => (
        <button
          key={String(o.value)}
          onClick={() => onChange(o.value)}
          className={clsx("min-h-10 flex-1 rounded-xl px-2 text-sm font-medium transition", value === o.value ? "bg-surface text-ink shadow-card" : "text-ink-2")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Ring({ value, size = 56, stroke = 7, color = "var(--color-vocab-ink)", children }: { value: number; size?: number; stroke?: number; color?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--color-surface-2)" strokeWidth={stroke} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, value))} className="transition-[stroke-dashoffset] duration-500" />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">{children}</div>
    </div>
  );
}

export function Progress({ value, tone = "ink" }: { value: number; tone?: "ink" | "vocab" | "grammar" | "sound" | "output" }) {
  const bg = { ink: "bg-ink", vocab: "bg-vocab-ink", grammar: "bg-grammar-ink", sound: "bg-sound-ink", output: "bg-output-ink" }[tone];
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
      <div className={clsx("h-full rounded-full transition-all duration-500", bg)} style={{ width: `${Math.round(Math.min(1, value) * 100)}%` }} />
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 mt-6 flex items-center justify-between">
      <h2 className="text-[15px] font-semibold text-ink">{children}</h2>
      {action}
    </div>
  );
}

export function Sheet({ open, onClose, children, title }: { open: boolean; onClose: () => void; children: ReactNode; title?: string }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true">
      <button aria-label="close" className="absolute inset-0 animate-fade bg-ink/30" onClick={onClose} />
      <div className="relative max-h-[85vh] w-full max-w-[430px] animate-rise overflow-y-auto rounded-t-[28px] bg-surface p-5 pb-8 shadow-pop">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line" />
        <div className="mb-2 flex items-center justify-between">
          {title ? <h3 className="text-lg font-semibold">{title}</h3> : <span />}
          <button onClick={onClose} aria-label="close" className="flex h-11 w-11 items-center justify-center rounded-full text-ink-2">
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
