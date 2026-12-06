"use client";
import clsx from "clsx";

export type Mood = "happy" | "thinking" | "celebrate" | "waiting" | "encourage" | "rest" | "writing";

/** Loomi — an original yarn-ball companion. Only the thread tail takes the language accent. */
export function Mascot({ mood = "happy", size = 96, accent = "var(--color-vocab)", className }: { mood?: Mood; size?: number; accent?: string; className?: string }) {
  const closed = mood === "celebrate" || mood === "rest";
  return (
    <svg
      viewBox="0 0 120 120"
      width={size}
      height={size}
      role="img"
      aria-label="Loomi"
      className={clsx(mood !== "rest" && "motion-safe:animate-[bob_2.4s_ease-in-out_infinite]", className)}
    >
      <style>{`@keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}@keyframes knit{0%,100%{transform:rotate(-6deg)}50%{transform:rotate(6deg)}}`}</style>
      {/* thread tail */}
      <path d="M86 88 C 100 96, 104 108, 92 112 C 84 115, 80 106, 88 104" fill="none" stroke={accent} strokeWidth="3.5" strokeLinecap="round" />
      {/* body */}
      <circle cx="58" cy="62" r="40" fill="var(--color-mascot)" stroke="var(--color-mascot-line)" strokeWidth="2.5" />
      {/* yarn wraps */}
      <path d="M26 46 C 46 38, 74 38, 92 50" fill="none" stroke="var(--color-mascot-line)" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
      <path d="M20 66 C 40 58, 80 58, 97 70" fill="none" stroke="var(--color-mascot-line)" strokeWidth="2" strokeLinecap="round" opacity="0.5" />
      <path d="M30 88 C 46 80, 72 80, 88 90" fill="none" stroke="var(--color-mascot-line)" strokeWidth="2" strokeLinecap="round" opacity="0.5" />
      {/* cheeks */}
      <ellipse cx="38" cy="72" rx="6" ry="3.5" fill="var(--color-mascot-cheek)" opacity="0.8" />
      <ellipse cx="78" cy="72" rx="6" ry="3.5" fill="var(--color-mascot-cheek)" opacity="0.8" />
      {/* eyes */}
      {closed ? (
        <>
          <path d="M42 62 q5 -6 10 0" fill="none" stroke="var(--color-ink)" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M64 62 q5 -6 10 0" fill="none" stroke="var(--color-ink)" strokeWidth="2.6" strokeLinecap="round" />
        </>
      ) : mood === "encourage" ? (
        <>
          <circle cx="47" cy="61" r="3.6" fill="var(--color-ink)" />
          <path d="M64 61 h10" stroke="var(--color-ink)" strokeWidth="2.6" strokeLinecap="round" />
        </>
      ) : mood === "thinking" ? (
        <>
          <circle cx="49" cy="58" r="3.6" fill="var(--color-ink)" />
          <circle cx="71" cy="58" r="3.6" fill="var(--color-ink)" />
        </>
      ) : (
        <>
          <circle cx="47" cy="61" r="3.6" fill="var(--color-ink)" />
          <circle cx="69" cy="61" r="3.6" fill="var(--color-ink)" />
        </>
      )}
      {/* mouth */}
      {mood === "waiting" ? (
        <path d="M53 76 h10" stroke="var(--color-ink)" strokeWidth="2.4" strokeLinecap="round" />
      ) : mood === "thinking" ? (
        <circle cx="58" cy="77" r="2.4" fill="var(--color-ink)" />
      ) : mood === "rest" ? (
        <path d="M54 76 q4 2 8 0" fill="none" stroke="var(--color-ink)" strokeWidth="2.2" strokeLinecap="round" />
      ) : (
        <path d={mood === "celebrate" ? "M50 73 q8 10 16 0 z" : "M51 74 q7 7 14 0"} fill={mood === "celebrate" ? "var(--color-bad)" : "none"} stroke="var(--color-ink)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {/* mood extras */}
      {mood === "thinking" && (
        <g fill="var(--color-ink-3)">
          <circle cx="96" cy="26" r="3" />
          <circle cx="104" cy="16" r="4" />
        </g>
      )}
      {mood === "rest" && (
        <text x="88" y="28" fontSize="16" fill="var(--color-ink-3)" fontWeight="700">z z</text>
      )}
      {mood === "celebrate" && (
        <g fill={accent}>
          <path d="M14 22 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z" />
          <path d="M102 30 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2z" />
          <circle cx="24" cy="98" r="3" />
        </g>
      )}
      {mood === "encourage" && <path d="M98 50 l6 -6 M100 58 h8 M98 66 l6 6" stroke={accent} strokeWidth="2.5" strokeLinecap="round" />}
      {mood === "writing" && (
        <g style={{ transformOrigin: "60px 100px", animation: "knit 0.9s ease-in-out infinite" }}>
          <path d="M30 108 L70 74" stroke="var(--color-ink-2)" strokeWidth="3" strokeLinecap="round" />
          <path d="M90 108 L50 74" stroke="var(--color-ink-2)" strokeWidth="3" strokeLinecap="round" />
          <circle cx="70" cy="74" r="3" fill={accent} />
          <circle cx="50" cy="74" r="3" fill={accent} />
        </g>
      )}
    </svg>
  );
}
