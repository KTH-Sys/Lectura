"use client";

import { useEffect, useState } from "react";

/*
  A looping, self-contained preview of what Lectura makes: a scene that draws on
  the words that name it. One clock drives the curve, the caption and the timeline.
*/

const DURATION = 9.6;

const WORDS: [string, number][] = [
  ["Check", 0.3], ["a", 0.65], ["sorted", 0.8], ["list", 1.2], ["one", 1.7], ["by", 2.0], ["one,", 2.2],
  ["and", 2.8], ["the", 3.0], ["steps", 3.2], ["grow", 3.55], ["linearly.", 3.85],
  ["Halve", 5.0], ["it", 5.4], ["every", 5.55], ["time,", 5.9], ["and", 6.3], ["they", 6.5], ["grow", 6.75], ["like", 7.05], ["log n.", 7.3],
];
const SENTENCE_BREAK = 12; // index of the first word of sentence two
const CUES = [
  { at: 1.7, label: 'cue("one by one")' },
  { at: 5.0, label: 'cue("halve")' },
];

const X0 = 70, Y0 = 300, X1 = 590;
const linearPath = `M${X0} ${Y0} L${X1} 118`;
// Stays under the linear line the whole way, so the gap reads at a glance.
const logY = (n: number) => Y0 - (72 * Math.log2(1 + 3 * n)) / 2;
const logPath = (() => {
  const pts: string[] = [];
  for (let i = 0; i <= 64; i++) {
    const n = i / 64;
    const x = X0 + (X1 - X0) * n;
    const y = logY(n);
    pts.push(`${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  return pts.join(" ");
})();

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => (v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2);
const fmt = (t: number) => `00:${t.toFixed(2).padStart(5, "0")}`;

function useClock() {
  const [t, setT] = useState(0);
  useEffect(() => {
    // Reduced motion: show one finished frame instead of looping.
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      setT(still ? 8.2 : ((now - start) / 1000) % DURATION);
      if (!still) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return t;
}

export function HeroScene() {
  const t = useClock();
  const lin = ease(clamp((t - 2.2) / 2.0));
  const log = ease(clamp((t - 5.0) / 2.6));
  const current = WORDS.reduce((acc, [, at], i) => (t >= at ? i : acc), -1);
  const sentence = current >= SENTENCE_BREAK || t >= 4.7 ? WORDS.slice(SENTENCE_BREAK) : WORDS.slice(0, SENTENCE_BREAK);
  const offset = sentence[0] === WORDS[0] ? 0 : SENTENCE_BREAK;
  const tip = (() => {
    const n = log;
    return { x: X0 + (X1 - X0) * n, y: logY(n) };
  })();

  return (
    <div className="card p-3 sm:p-4 !rounded-[32px]" aria-label="Preview: a scene that animates on the narrated words" role="img">
      {/* frame */}
      <div className="paper relative aspect-video overflow-hidden rounded-[22px] border border-line">
        <div className="viewfinder absolute inset-3" />
        <div className="tc absolute right-5 top-4 flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-teal pulse-dot" />
          {fmt(t)} / {fmt(DURATION)}
        </div>

        <svg viewBox="0 0 640 360" className="absolute inset-0 h-full w-full" aria-hidden>
          <text x="40" y="54" className="fill-ink font-[family-name:var(--font-display)]" fontSize="22" letterSpacing="-0.4">
            Why binary search is fast
          </text>
          <line x1="40" y1="66" x2="74" y2="66" stroke="var(--color-accent)" strokeWidth="3" strokeLinecap="round" />

          {/* axes */}
          <g stroke="rgb(244 243 238 / 0.45)" strokeWidth="1.4">
            <line x1={X0} y1={Y0} x2={X1 + 18} y2={Y0} />
            <line x1={X0} y1={Y0} x2={X0} y2={96} />
            {[0.25, 0.5, 0.75, 1].map((f) => (
              <line key={f} x1={X0 + (X1 - X0) * f} y1={Y0} x2={X0 + (X1 - X0) * f} y2={Y0 + 6} />
            ))}
          </g>
          <text x={X1 + 10} y={Y0 + 22} className="fill-faint font-[family-name:var(--font-code)]" fontSize="12">n</text>
          <text x={X0 - 8} y={88} className="fill-faint font-[family-name:var(--font-code)]" fontSize="12" textAnchor="middle">steps</text>

          {/* curves */}
          <path d={linearPath} fill="none" stroke="rgb(244 243 238 / 0.55)" strokeWidth="2" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - lin} />
          <text x={X1 - 4} y={104} className="fill-muted font-[family-name:var(--font-code)]" fontSize="13" textAnchor="end" opacity={clamp((lin - 0.85) / 0.15)}>
            O(n)
          </text>
          <path d={logPath} fill="none" stroke="var(--color-teal)" strokeWidth="3" strokeLinecap="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - log} />
          {log > 0 && log < 1 && <circle cx={tip.x} cy={tip.y} r="5" fill="var(--color-teal)" />}
          <text x={X1 - 4} y={216} className="fill-teal font-[family-name:var(--font-code)]" fontSize="13" textAnchor="end" opacity={clamp((log - 0.85) / 0.15)}>
            O(log n)
          </text>
        </svg>

        {/* caption band */}
        <div className="absolute inset-x-0 bottom-4 flex justify-center px-6">
          <p className="max-w-[92%] rounded-md bg-black/70 px-3 py-1 text-center text-[0.8rem] leading-snug sm:text-[0.92rem]">
            {sentence.map(([w], j) => {
              const i = offset + j;
              return (
                <span key={i} className={i === current ? "text-teal" : i < current ? "text-ink" : "text-ink/30"}>
                  {w}{" "}
                </span>
              );
            })}
          </p>
        </div>
      </div>

      {/* timeline */}
      <div className="mt-3 select-none px-1 pb-1">
        <div className="relative">
          <div className="relative h-5">
            {Array.from({ length: Math.floor(DURATION * 2) + 1 }, (_, k) => k / 2).map((s) => (
              <span key={s} className="absolute bottom-0" style={{ left: `${(s / DURATION) * 100}%` }}>
                <span className={`block w-px bg-white/20 ${s % 1 === 0 ? "h-2.5" : "h-1.5"}`} />
                {s % 2 === 0 && <span className="tc absolute -top-1 left-1 !text-[0.6rem]">{s}s</span>}
              </span>
            ))}
          </div>
          <div className="relative mt-1.5 h-4 rounded-[5px] bg-white/[0.03]">
            {WORDS.map(([w, at], i) => (
              <span
                key={i}
                className={`absolute top-1 h-2 rounded-[2px] transition-colors ${i === current ? "bg-accent" : i < current ? "bg-white/35" : "bg-white/10"}`}
                style={{ left: `${(at / DURATION) * 100}%`, width: `${Math.max(1.2, w.length * 0.42)}%` }}
              />
            ))}
          </div>
          <div className="relative mt-2 h-6">
            {CUES.map((c) => (
              <span key={c.at} className="absolute flex items-center gap-1.5" style={{ left: `${(c.at / DURATION) * 100}%` }}>
                <span className={`h-3 w-px ${t >= c.at ? "bg-accent" : "bg-white/30"}`} />
                <span className={`font-[family-name:var(--font-code)] text-[0.66rem] ${t >= c.at ? "text-accent" : "text-faint"}`}>{c.label}</span>
              </span>
            ))}
          </div>
          <span className="pointer-events-none absolute bottom-0 top-0 w-px bg-accent" style={{ left: `${(t / DURATION) * 100}%` }} />
        </div>
      </div>
    </div>
  );
}
