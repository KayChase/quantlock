"use client";

import { useId, useMemo, useRef, useState } from "react";
import { type Zone, ZONE_STYLE } from "@/lib/bench/types";

// Hand-built SVG charts (no chart library): single y-axis, 2px lines, recessive
// grid, hover crosshair + tooltip, legend for 2+ series, and a table view.

export type Series = { name: string; color: string; points: { x: number; y: number | null }[] };
export type Band = { x0: number; x1: number; zone: Zone };

const W = 720;
const PAD = { l: 52, r: 14, t: 24, b: 34 };

function niceMax(v: number): number {
  if (!(v > 0)) return 1;
  const mag = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * mag) return m * mag;
  return 10 * mag;
}

const fmt = (v: number | null | undefined, digits = 1) =>
  v === null || v === undefined ? "—" : Number.isInteger(v) ? v.toLocaleString("en-US") : v.toLocaleString("en-US", { maximumFractionDigits: digits });

export function LineChart({
  title, series, xLabel, yLabel, unit = "", bands = [], height = 220, xFormat = (x: number) => String(x),
}: {
  title: string;
  series: Series[];
  xLabel: string;
  yLabel: string;
  unit?: string;
  bands?: Band[];
  height?: number;
  xFormat?: (x: number) => string;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const id = useId();
  const xs = useMemo(() => [...new Set(series.flatMap((s) => s.points.map((p) => p.x)))].sort((a, b) => a - b), [series]);
  const ys = series.flatMap((s) => s.points.map((p) => p.y)).filter((y): y is number => y !== null);
  const H = height;

  if (!xs.length || !ys.length) {
    return (
      <figure className="rounded-xl border bg-card/60 p-4">
        <figcaption className="text-sm font-medium">{title}</figcaption>
        <p className="mt-6 mb-4 text-center text-sm text-muted-foreground">Waiting for data…</p>
      </figure>
    );
  }
  const bandXs = bands.flatMap((b) => [b.x0, b.x1]);
  const x0 = Math.min(...xs, ...bandXs);
  const x1 = Math.max(...xs, ...bandXs, x0 + 1);
  const ymax = niceMax(Math.max(...ys));
  const sx = (x: number) => PAD.l + ((x - x0) / (x1 - x0)) * (W - PAD.l - PAD.r);
  const sy = (y: number) => H - PAD.b - (y / ymax) * (H - PAD.t - PAD.b);

  function onMove(e: React.MouseEvent<SVGSVGElement>) {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const vx = ((e.clientX - rect.left) / rect.width) * W;
    let best = xs[0];
    for (const x of xs) if (Math.abs(sx(x) - vx) < Math.abs(sx(best) - vx)) best = x;
    setHover(best);
  }

  const hx = hover === null ? null : sx(hover);
  const tipLeft = hx !== null && hx > W * 0.6;

  return (
    <figure className="rounded-xl border bg-card/60 p-4" aria-labelledby={`${id}-t`}>
      <figcaption id={`${id}-t`} className="text-sm font-medium">{title}</figcaption>
      <div className="relative mt-2">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="w-full touch-none select-none"
          role="img"
          aria-label={`${title}: ${yLabel} by ${xLabel}. A table view is available below.`}
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
        >
          {bands.map((b, i) => (
            <rect key={i} x={sx(b.x0)} y={PAD.t} width={Math.max(1, sx(b.x1) - sx(b.x0))} height={H - PAD.t - PAD.b}
              fill={ZONE_STYLE[b.zone].color} fillOpacity={0.14} />
          ))}
          {[0, 0.25, 0.5, 0.75, 1].map((f) => (
            <g key={f}>
              <line x1={PAD.l} x2={W - PAD.r} y1={sy(ymax * f)} y2={sy(ymax * f)} className="stroke-border" strokeWidth={1} />
              <text x={PAD.l - 6} y={sy(ymax * f) + 4} textAnchor="end" fontSize={11} className="fill-muted-foreground">{fmt(ymax * f, 0)}</text>
            </g>
          ))}
          {[0, 0.2, 0.4, 0.6, 0.8, 1].map((f) => {
            const xv = x0 + (x1 - x0) * f;
            return <text key={f} x={sx(xv)} y={H - PAD.b + 15} textAnchor="middle" fontSize={11} className="fill-muted-foreground">{xFormat(Math.round(xv))}</text>;
          })}
          <text x={(PAD.l + W - PAD.r) / 2} y={H - 4} textAnchor="middle" fontSize={11} className="fill-muted-foreground">{xLabel}</text>
          <text x={4} y={2} fontSize={11} className="fill-muted-foreground" dominantBaseline="hanging">{yLabel}</text>
          {series.map((s) => {
            const segs: string[][] = [[]];
            for (const p of s.points) {
              if (p.y === null) segs.push([]);
              else segs[segs.length - 1].push(`${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`);
            }
            return segs.filter((g) => g.length).map((g, i) =>
              g.length === 1
                ? <circle key={`${s.name}${i}`} cx={g[0].split(",")[0]} cy={g[0].split(",")[1]} r={3} fill={s.color} />
                : <polyline key={`${s.name}${i}`} points={g.join(" ")} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />);
          })}
          {hx !== null && (
            <>
              <line x1={hx} x2={hx} y1={PAD.t} y2={H - PAD.b} className="stroke-muted-foreground" strokeDasharray="3 3" />
              {series.map((s) => {
                const p = s.points.find((q) => q.x === hover);
                return p && p.y !== null ? <circle key={s.name} cx={hx} cy={sy(p.y)} r={4.5} fill={s.color} className="stroke-background" strokeWidth={2} /> : null;
              })}
            </>
          )}
        </svg>
        {hover !== null && hx !== null && (
          <div
            className="pointer-events-none absolute top-2 z-10 min-w-36 rounded-lg border bg-popover px-3 py-2 text-xs shadow-lg"
            style={tipLeft ? { right: `${100 - (hx / W) * 100 + 2}%` } : { left: `${(hx / W) * 100 + 2}%` }}
          >
            <p className="font-medium">{xLabel}: {xFormat(hover)}</p>
            {series.map((s) => (
              <p key={s.name} className="flex items-center gap-2">
                <span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: s.color }} />
                <span className="text-muted-foreground">{s.name}</span>
                <span className="ml-auto tabular-nums">{fmt(s.points.find((q) => q.x === hover)?.y)}{unit}</span>
              </p>
            ))}
            {bands.find((b) => hover >= b.x0 && hover <= b.x1) && (
              <p className="mt-1 text-muted-foreground">Zone: {ZONE_STYLE[bands.find((b) => hover >= b.x0 && hover <= b.x1)!.zone].label}</p>
            )}
          </div>
        )}
      </div>
      {(series.length > 1 || bands.length > 0) && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {series.length > 1 && series.map((s) => (
            <span key={s.name} className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-0.5 w-4 rounded" style={{ background: s.color }} />{s.name}</span>
          ))}
          {[...new Set(bands.map((b) => b.zone))].map((z) => (
            <span key={z} className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block size-3 rounded-sm" style={{ background: ZONE_STYLE[z].color, opacity: 0.45 }} />{ZONE_STYLE[z].label} zone
            </span>
          ))}
        </div>
      )}
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-muted-foreground">Show as table</summary>
        <div className="mt-2 max-h-56 overflow-auto">
          <table className="w-full tabular-nums">
            <thead className="text-left text-muted-foreground">
              <tr><th className="pr-3 font-medium">{xLabel}</th>{series.map((s) => <th key={s.name} className="pr-3 font-medium">{s.name}{unit && ` (${unit.trim()})`}</th>)}</tr>
            </thead>
            <tbody>
              {xs.map((x) => (
                <tr key={x}><td className="pr-3">{xFormat(x)}</td>{series.map((s) => <td key={s.name} className="pr-3">{fmt(s.points.find((p) => p.x === x)?.y)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** Horizontal bars, value printed on every row (a short list, so direct labels fit). */
export function BarList({ title, rows, unit }: { title: string; rows: { label: string; value: number; color: string; group: string }[]; unit: string }) {
  const [hover, setHover] = useState<string | null>(null);
  const top = Math.max(1, ...rows.map((r) => r.value));
  const groups = [...new Map(rows.map((r) => [r.group, r.color])).entries()];
  return (
    <figure className="rounded-xl border bg-card/60 p-4">
      <figcaption className="text-sm font-medium">{title}</figcaption>
      <ul className="mt-3 space-y-1.5">
        {rows.map((r) => (
          <li key={r.label} className={`grid grid-cols-[minmax(7rem,14rem)_1fr_auto] items-center gap-3 rounded px-1 text-sm ${hover === r.label ? "bg-muted/50" : ""}`}
            onMouseEnter={() => setHover(r.label)} onMouseLeave={() => setHover(null)}>
            <span className="truncate text-muted-foreground" title={r.label}>{r.label}</span>
            <span className="h-3.5 overflow-hidden rounded-r bg-muted/40">
              <span className="block h-full rounded-r" style={{ width: `${Math.max(0.5, (r.value / top) * 100)}%`, background: r.color }} />
            </span>
            <span className="tabular-nums">{fmt(r.value, 0)} {unit}</span>
          </li>
        ))}
      </ul>
      {groups.length > 1 && (
        <div className="mt-3 flex gap-4 text-xs text-muted-foreground">
          {groups.map(([g, c]) => <span key={g} className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: c }} />{g}</span>)}
        </div>
      )}
    </figure>
  );
}
