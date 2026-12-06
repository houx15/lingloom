"use client";
import { useId } from "react";
import clsx from "clsx";

export type Mood = "happy" | "thinking" | "celebrate" | "waiting" | "encourage" | "rest" | "writing";

const CSS = `
.lm-shadow{transform-box:fill-box;transform-origin:center}
.lm-body,.lm-blink,.lm-sprout,.lm-arm-l,.lm-arm-r{transform-box:fill-box}
.lm-body{transform-origin:50% 100%}
.lm-blink{transform-origin:center}
.lm-sprout{transform-origin:50% 100%}
.lm-arm-l{transform-origin:100% 50%}
.lm-arm-r{transform-origin:0% 50%}
@media (prefers-reduced-motion:no-preference){
.lm .lm-body{animation:lm-jelly 2.6s ease-in-out infinite}
.lm .lm-shadow{animation:lm-shadow 2.6s ease-in-out infinite}
.lm .lm-blink{animation:lm-blink 4.2s infinite}
.lm .lm-sprout{animation:lm-sway 3.2s ease-in-out infinite}
.lm-celebrate .lm-body{animation:lm-hop .9s cubic-bezier(.3,.7,.4,1) infinite}
.lm-celebrate .lm-shadow{animation:lm-hop-shadow .9s cubic-bezier(.3,.7,.4,1) infinite}
.lm-celebrate .lm-arm-l{animation:lm-wave-l .45s ease-in-out infinite alternate}
.lm-celebrate .lm-arm-r{animation:lm-wave-r .45s ease-in-out infinite alternate}
.lm-encourage .lm-arm-r{animation:lm-wave-r .8s ease-in-out infinite alternate}
.lm-rest .lm-body{animation:lm-breathe 4.5s ease-in-out infinite}
.lm-thinking .lm-body{animation:lm-tilt 3s ease-in-out infinite}
.lm-waiting .lm-body{animation:lm-tilt 4s ease-in-out infinite}
.lm-writing .lm-pen{animation:lm-scribble .5s ease-in-out infinite alternate;transform-box:fill-box;transform-origin:0% 100%}
}
@keyframes lm-jelly{0%,100%{transform:scale(1,1)}30%{transform:scale(1.04,.95)}55%{transform:scale(.97,1.04) translateY(-2px)}75%{transform:scale(1.01,.99)}}
@keyframes lm-shadow{0%,100%{transform:scale(1)}55%{transform:scale(.9)}}
@keyframes lm-hop{0%,100%{transform:translateY(0) scale(1.06,.92)}40%{transform:translateY(-9px) scale(.95,1.06)}70%{transform:translateY(-4px) scale(1,1)}}
@keyframes lm-hop-shadow{0%,100%{transform:scale(1.05)}40%{transform:scale(.7)}}
@keyframes lm-breathe{0%,100%{transform:scale(1.03,.96)}50%{transform:scale(1,1)}}
@keyframes lm-tilt{0%,100%{transform:rotate(-3deg)}50%{transform:rotate(3deg)}}
@keyframes lm-blink{0%,90%,100%{transform:scaleY(1)}94%{transform:scaleY(.1)}}
@keyframes lm-sway{0%,100%{transform:rotate(-8deg)}50%{transform:rotate(8deg)}}
@keyframes lm-wave-l{from{transform:rotate(10deg)}to{transform:rotate(-25deg)}}
@keyframes lm-wave-r{from{transform:rotate(-10deg)}to{transform:rotate(25deg)}}
@keyframes lm-scribble{from{transform:rotate(-6deg)}to{transform:rotate(6deg)}}
`;

const BODY = "M60 22 C80 22 95 37 98 58 C101 80 95 101 60 101 C25 101 19 80 22 58 C25 37 40 22 60 22 Z";
const INK = "var(--color-mascot-eye)";

/** Loomi — an original soft mochi-blob companion. Only the sprout takes the language accent. */
export function Mascot({ mood = "happy", size = 96, accent = "var(--color-vocab)", className }: { mood?: Mood; size?: number; accent?: string; className?: string }) {
  const id = useId().replace(/:/g, "");
  const closed = mood === "celebrate" || mood === "rest";
  const armsUp = mood === "celebrate";
  const look = mood === "thinking" ? { x: 2, y: -3 } : { x: 0, y: 0 };
  return (
    <svg viewBox="0 0 120 120" width={size} height={size} role="img" aria-label="Loomi" className={clsx("lm", `lm-${mood}`, "overflow-visible", className)}>
      <style>{CSS}</style>
      <defs>
        <radialGradient id={`b${id}`} cx="38%" cy="30%" r="80%">
          <stop offset="0%" stopColor="var(--color-mascot-hi)" />
          <stop offset="55%" stopColor="var(--color-mascot)" />
          <stop offset="100%" stopColor="var(--color-mascot-deep)" />
        </radialGradient>
        <radialGradient id={`c${id}`}>
          <stop offset="0%" stopColor="var(--color-mascot-cheek)" stopOpacity="0.85" />
          <stop offset="100%" stopColor="var(--color-mascot-cheek)" stopOpacity="0" />
        </radialGradient>
      </defs>

      <ellipse className="lm-shadow" cx="60" cy="108" rx="30" ry="4.5" fill={INK} opacity="0.1" />

      <g className="lm-body">
        {/* arms */}
        <ellipse className="lm-arm-l" cx={armsUp ? 19 : 21} cy={armsUp ? 54 : 76} rx="8" ry="6" fill={`url(#b${id})`} transform={armsUp ? "rotate(-35 19 54)" : undefined} />
        <ellipse className="lm-arm-r" cx={armsUp || mood === "encourage" ? 101 : 99} cy={armsUp || mood === "encourage" ? 54 : 76} rx="8" ry="6" fill={`url(#b${id})`} transform={armsUp || mood === "encourage" ? "rotate(35 101 54)" : undefined} />

        {/* sprout */}
        <g className="lm-sprout">
          <path d="M60 24 C58 14 51 9 44 10 C46 18 53 23 60 24 Z" fill={accent} />
          <path d="M60 24 C62 13 69 8 77 10 C74 19 67 23 60 24 Z" fill={accent} opacity="0.8" />
        </g>

        <path d={BODY} fill={`url(#b${id})`} />
        <ellipse cx="44" cy="40" rx="11" ry="6" fill="var(--color-mascot-hi)" opacity="0.7" transform="rotate(-28 44 40)" />

        {/* cheeks */}
        <ellipse cx="38" cy="73" rx="9" ry="6" fill={`url(#c${id})`} />
        <ellipse cx="82" cy="73" rx="9" ry="6" fill={`url(#c${id})`} />

        {/* eyes */}
        {closed ? (
          <g fill="none" stroke={INK} strokeWidth="3.4" strokeLinecap="round">
            {mood === "rest" ? (
              <>
                <path d="M43 64 q5 4 10 0" />
                <path d="M67 64 q5 4 10 0" />
              </>
            ) : (
              <>
                <path d="M43 65 q5 -7 10 0" />
                <path d="M67 65 q5 -7 10 0" />
              </>
            )}
          </g>
        ) : (
          <g className="lm-blink">
            <ellipse cx={48 + look.x} cy={62 + look.y} rx="5" ry="6.2" fill={INK} />
            {mood === "encourage" ? (
              <path d="M67 63 q5 -5 10 0" fill="none" stroke={INK} strokeWidth="3.4" strokeLinecap="round" />
            ) : (
              <ellipse cx={72 + look.x} cy={62 + look.y} rx="5" ry="6.2" fill={INK} />
            )}
            <circle cx={49.6 + look.x} cy={60 + look.y} r="1.7" fill="var(--color-surface)" />
            {mood !== "encourage" && <circle cx={73.6 + look.x} cy={60 + look.y} r="1.7" fill="var(--color-surface)" />}
          </g>
        )}

        {/* mouth */}
        {mood === "thinking" ? (
          <ellipse cx="62" cy="76" rx="2.6" ry="3" fill={INK} />
        ) : mood === "waiting" ? (
          <ellipse cx="60" cy="76" rx="4" ry="1.8" fill={INK} />
        ) : mood === "rest" ? (
          <ellipse cx="60" cy="76" rx="2.4" ry="1.6" fill={INK} opacity="0.7" />
        ) : (
          <g>
            <path d={mood === "celebrate" ? "M52 72 Q60 85 68 72 Z" : "M54.5 72 Q60 80 65.5 72 Z"} fill={INK} />
            <path d={mood === "celebrate" ? "M55.5 78 Q60 74 64.5 78 Q60 82 55.5 78 Z" : "M57 76.5 Q60 74.5 63 76.5 Q60 78.5 57 76.5 Z"} fill="var(--color-mascot-cheek)" />
          </g>
        )}

        {mood === "writing" && (
          <g className="lm-pen">
            <rect x="86" y="62" width="6" height="26" rx="3" fill={accent} transform="rotate(30 89 75)" />
            <circle cx="96" cy="84" r="2.4" fill={INK} />
          </g>
        )}
      </g>

      {/* mood extras (outside the jelly group so they stay put) */}
      {mood === "thinking" && (
        <g fill="var(--color-ink-3)" opacity="0.6">
          <circle cx="98" cy="30" r="3.2" />
          <circle cx="106" cy="19" r="4.6" />
        </g>
      )}
      {mood === "rest" && (
        <g fill="var(--color-ink-3)" fontWeight="800" opacity="0.7">
          <text x="90" y="32" fontSize="14">z</text>
          <text x="100" y="20" fontSize="10">z</text>
        </g>
      )}
      {mood === "celebrate" && (
        <g fill={accent}>
          <path d="M12 26 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z" />
          <path d="M106 28 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2z" />
          <circle cx="16" cy="96" r="3" />
          <circle cx="104" cy="96" r="2.4" />
        </g>
      )}
    </svg>
  );
}
