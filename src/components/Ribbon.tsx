/*
  Background "voice ribbon": a sweep of narration waveforms drawn as thin strands of light.
  Purely decorative. Paths are computed deterministically (rounded) so server and client
  render the same markup.
*/

const W = 1440;
const H = 640;

function strandPath(i: number, n: number, start: number, rise: number) {
  const t = n === 1 ? 0 : i / (n - 1) - 0.5; // -0.5 … 0.5 across the band
  const pts: string[] = [];
  for (let k = 0; k <= 120; k++) {
    const u = k / 120;
    const x = u * W;
    // A long arc that rises from bottom-left to top-right…
    const base = H * start - u * H * rise - Math.sin(u * Math.PI) * 70;
    // …with the band fanning out and each strand carrying its own wave.
    const spread = t * 150 * (0.35 + u);
    const wave = Math.sin(u * Math.PI * 2.4 + i * 0.42) * 22 * (1 - Math.abs(t) * 1.2) + Math.sin(u * Math.PI * 7 + i) * 4;
    pts.push(`${k ? "L" : "M"}${x.toFixed(1)} ${(base + spread + wave).toFixed(1)}`);
  }
  return pts.join(" ");
}

export function Ribbon({
  id,
  strands = 15,
  start = 0.92,
  rise = 0.62,
  className = "",
}: {
  id: string;
  strands?: number;
  /** Height of the band at the left edge, as a fraction of the box (1 = bottom). */
  start?: number;
  /** How far the band climbs from left to right, as a fraction of the box height. */
  rise?: number;
  className?: string;
}) {
  const paths = Array.from({ length: strands }, (_, i) => strandPath(i, strands, start, rise));
  const mid = Math.floor(strands / 2);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={`ribbon pointer-events-none ${className}`} aria-hidden>
      <defs>
        <linearGradient id={`${id}-stroke`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#4f7cff" stopOpacity="0" />
          <stop offset="0.3" stopColor="#4f7cff" stopOpacity="0.35" />
          <stop offset="0.5" stopColor="#4f7cff" stopOpacity="0.9" />
          <stop offset="0.68" stopColor="#7fb6ff" stopOpacity="1" />
          <stop offset="0.85" stopColor="#7fe0d4" stopOpacity="0.9" />
          <stop offset="1" stopColor="#7fe0d4" stopOpacity="0" />
        </linearGradient>
        <filter id={`${id}-glow`} x="-10%" y="-40%" width="120%" height="180%">
          <feGaussianBlur stdDeviation="22" />
        </filter>
      </defs>

      {/* soft light under the band */}
      <g filter={`url(#${id}-glow)`} opacity="0.55" className="sway" style={{ animationDuration: "14s" }}>
        {[mid - 1, mid, mid + 1].map((i) => (
          <path key={i} d={paths[i]} fill="none" stroke={`url(#${id}-stroke)`} strokeWidth="26" />
        ))}
      </g>

      {/* strands */}
      {paths.map((d, i) => {
        const edge = Math.abs(i - mid) / Math.max(1, mid);
        return (
          <path
            key={i}
            d={d}
            fill="none"
            stroke={`url(#${id}-stroke)`}
            strokeWidth={i === mid ? 1.8 : 1}
            opacity={Math.max(0.1, 0.9 - edge * 0.8)}
            className="sway"
            style={{ animationDelay: `${-i * 0.7}s`, animationDuration: `${9 + (i % 4)}s` }}
          />
        );
      })}
    </svg>
  );
}
