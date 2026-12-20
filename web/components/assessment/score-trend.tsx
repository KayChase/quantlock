"use client";

// Score over time. Single series: no legend (the title names it). Static fallback table
// for screen readers and print; hover/focus shows the exact value.
import { useState } from "react";

type Point = { at: string; score: number };
const W = 640, H = 180, PAD = { l: 32, r: 12, t: 12, b: 26 };
// UTC on both server and browser: a local time zone would render a different date
// near midnight and break hydration.
const fmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function ScoreTrend({ points }: { points: Point[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) return <p className="text-sm text-muted-foreground">The trend appears after your next check.</p>;
  const t0 = new Date(points[0].at).getTime();
  const t1 = new Date(points.at(-1)!.at).getTime() || t0 + 1;
  const x = (at: string) => PAD.l + ((new Date(at).getTime() - t0) / Math.max(t1 - t0, 1)) * (W - PAD.l - PAD.r);
  const y = (s: number) => PAD.t + (1 - s / 100) * (H - PAD.t - PAD.b);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(p.at).toFixed(1)},${y(p.score).toFixed(1)}`).join(" ");
  const h = hover !== null ? points[hover] : null;
  return (
    <figure className="space-y-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Readiness score from ${points[0].score} to ${points.at(-1)!.score}`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          let best = 0;
          points.forEach((p, i) => { if (Math.abs(x(p.at) - px) < Math.abs(x(points[best].at) - px)) best = i; });
          setHover(best);
        }}>
        {[0, 50, 100].map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className="stroke-border" strokeWidth={1} />
            <text x={PAD.l - 6} y={y(v) + 4} textAnchor="end" fontSize={11} className="fill-muted-foreground">{v}</text>
          </g>
        ))}
        <text x={PAD.l} y={H - 6} fontSize={11} className="fill-muted-foreground">{fmt.format(new Date(points[0].at))}</text>
        <text x={W - PAD.r} y={H - 6} fontSize={11} className="fill-muted-foreground" textAnchor="end">{fmt.format(new Date(points.at(-1)!.at))}</text>
        <path d={d} fill="none" stroke="#5b8cff" strokeWidth={2} strokeLinejoin="round" />
        {h && hover !== null && (
          <g>
            <line x1={x(h.at)} x2={x(h.at)} y1={PAD.t} y2={H - PAD.b} className="stroke-muted-foreground" strokeWidth={1} strokeDasharray="3 3" />
            <circle cx={x(h.at)} cy={y(h.score)} r={5} fill="#5b8cff" className="stroke-background" strokeWidth={2} />
          </g>
        )}
        <circle cx={x(points.at(-1)!.at)} cy={y(points.at(-1)!.score)} r={4} fill="#5b8cff" className="stroke-background" strokeWidth={2} />
      </svg>
      <p className="h-5 text-sm" aria-live="polite">{h ? `${fmt.format(new Date(h.at))}: ${h.score} / 100` : ""}</p>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">Show as table</summary>
        <table className="mt-2 text-sm"><tbody>
          {points.map((p) => <tr key={p.at}><td className="pr-6">{fmt.format(new Date(p.at))}</td><td>{p.score}</td></tr>)}
        </tbody></table>
      </details>
    </figure>
  );
}
