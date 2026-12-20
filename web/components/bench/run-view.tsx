"use client";

import { Download } from "lucide-react";
import { type Band, LineChart } from "@/components/bench/charts";
import { reportUrl } from "@/components/bench/api";
import { buttonVariants } from "@/components/ui/button";
import { type CapacityPoint, COLORS, type Finding, type TestRun, ZONE_STYLE } from "@/lib/bench/types";
import { cn } from "@/lib/utils";

const n = (v: number | null | undefined, unit = "", digits = 1) =>
  v === null || v === undefined ? "Not measured" : `${v.toLocaleString("en-US", { maximumFractionDigits: digits })}${unit}`;

const SEV: Record<Finding["severity"], string> = {
  high: "bg-red-500/20 text-red-200", medium: "bg-amber-500/20 text-amber-200", low: "bg-blue-500/20 text-blue-200", info: "bg-muted text-muted-foreground",
};

export function Findings({ findings, recommendations }: { findings: Finding[]; recommendations: string[] }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="rounded-xl border bg-card/60 p-4">
        <h3 className="font-medium">Findings and bottlenecks</h3>
        <ul className="mt-3 space-y-3">
          {findings.map((f) => (
            <li key={f.title} className="text-sm">
              <span className={cn("mr-2 rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase", SEV[f.severity])}>{f.severity}</span>
              <span className="font-medium">{f.title}</span>
              <p className="mt-1 text-muted-foreground">{f.detail}</p>
            </li>
          ))}
          {!findings.length && <li className="text-sm text-muted-foreground">None.</li>}
        </ul>
      </section>
      <section className="rounded-xl border bg-card/60 p-4">
        <h3 className="font-medium">Recommendations</h3>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
          {recommendations.map((r) => <li key={r}>{r}</li>)}
          {!recommendations.length && <li className="list-none">None.</li>}
        </ol>
      </section>
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg bg-muted/50 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-xl font-semibold tabular-nums">{value}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

function Capacity({ label, p, tone }: { label: string; p: CapacityPoint | null; tone: string }) {
  return (
    <div className="rounded-lg border bg-card/60 p-3" style={{ borderLeft: `3px solid ${tone}`, borderRadius: 0 }}>
      <p className="text-xs text-muted-foreground">{label}</p>
      {p ? (
        <>
          <p className="mt-0.5 text-lg font-semibold tabular-nums">{p.rps.toLocaleString()} req/s</p>
          <p className="text-xs text-muted-foreground">{p.vus} users · p95 {n(p.p95_ms, " ms")} · {p.error_pct}% errors</p>
          {p.reason && <p className="mt-1 text-xs text-muted-foreground">{p.reason}</p>}
        </>
      ) : <p className="mt-0.5 text-sm text-muted-foreground">Not reached in this run</p>}
    </div>
  );
}

export function RunView({ run, pqcId }: { run: TestRun; pqcId: string | null }) {
  const s = run.snapshots;
  const last = s.at(-1);
  const live = run.status === "running";
  const sum = s.reduce((a, x) => ({ ok: a.ok + x.ok, failed: a.failed + x.failed }), { ok: 0, failed: 0 });
  const totals = run.totals;
  const ok = totals?.ok ?? sum.ok;
  const failed = totals?.failed ?? sum.failed;
  const a = run.analysis;
  const timeBands: Band[] = run.steps.map((st) => ({ x0: st.start_t, x1: st.end_t + 1, zone: st.zone }));
  const step = run.kind === "breaking_point" && "step_vus" in run.config ? run.config.step_vus : 10;
  const vuBands: Band[] = run.steps.map((st) => ({ x0: st.vus - step / 2, x1: st.vus + step / 2, zone: st.zone }));
  const mem = s.map((x) => ({ x: x.t, y: x.target_mem_bytes === null ? null : Math.round(x.target_mem_bytes / 1e5) / 10 }));
  // Live: the latest second. Finished: the peak, since the last second is usually the quiet recovery phase.
  const peak = (vals: (number | null)[]) => {
    const v = vals.filter((x): x is number => x !== null);
    return v.length ? Math.max(...v) : null;
  };
  const cpu = live ? last?.target_cpu_pct ?? null : peak(s.map((x) => x.target_cpu_pct));
  const memBytes = live ? last?.target_mem_bytes ?? null : peak(s.map((x) => x.target_mem_bytes));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            {run.kind === "breaking_point" ? "Breaking point analysis" : "Load test"} <span className="font-mono text-sm text-muted-foreground">{run.id}</span>
          </h2>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {live ? <>Running · {last?.phase ?? "starting"} · {last?.active_vus ?? 0} users · {s.length} s elapsed</>
              : <>{run.status[0].toUpperCase() + run.status.slice(1)}{run.stop_reason ? ` · ${run.stop_reason}` : ""}</>}
          </p>
        </div>
        {!live && (
          <div className="flex flex-wrap gap-2">
            <a className={buttonVariants({ variant: "outline" })} href={reportUrl(run.id, pqcId)}><Download aria-hidden className="size-4" />Report (HTML)</a>
            <a className={buttonVariants({ variant: "outline" })} href={`/api/admin/bench/tests/${run.id}/snapshots.csv`}><Download aria-hidden className="size-4" />CSV</a>
            <a className={buttonVariants({ variant: "outline" })} href={`/api/admin/bench/tests/${run.id}`} download={`bench-${run.id}.json`}><Download aria-hidden className="size-4" />JSON</a>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        <Tile label={live ? "Requests/s now" : "Average req/s"} value={n(live ? last?.rps : totals?.rps_avg, "", 0)} sub={totals ? `peak ${n(totals.rps_peak, "", 0)}` : undefined} />
        <Tile label="p50 latency" value={n(live ? last?.p50_ms : totals?.p50_ms, " ms")} />
        <Tile label="p95 latency" value={n(live ? last?.p95_ms : totals?.p95_ms, " ms")} />
        <Tile label="p99 latency" value={n(live ? last?.p99_ms : totals?.p99_ms, " ms")} />
        <Tile label="Succeeded" value={ok.toLocaleString()} />
        <Tile label="Failed" value={failed.toLocaleString()} sub={ok + failed ? `${((100 * failed) / (ok + failed)).toFixed(2)}%` : undefined} />
        <Tile label={live ? "Server CPU" : "Peak server CPU"} value={n(cpu, "%", 0)} sub={run.target.cpu_limit_cores ? `limit ${run.target.cpu_limit_cores} core` : "of one core"} />
        <Tile label={live ? "Server memory" : "Peak server memory"} value={memBytes ? `${(memBytes / 1e6).toFixed(0)} MB` : "Not measured"}
          sub={run.target.mem_limit_bytes ? `of ${(run.target.mem_limit_bytes / 1e6).toFixed(0)} MB` : undefined} />
      </div>

      {run.kind === "breaking_point" && (a || run.steps.length > 0) && (
        <section className="space-y-4">
          {a && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Capacity label="Maximum stable capacity" p={a.max_stable_capacity} tone={ZONE_STYLE.stable.color} />
              <Capacity label="First performance degradation" p={a.first_degradation} tone={ZONE_STYLE.degraded.color} />
              <Capacity label="Critical performance threshold" p={a.critical_threshold} tone={ZONE_STYLE.critical.color} />
              <Capacity label="Maximum tested capacity" p={a.max_tested_capacity} tone="var(--color-muted-foreground)" />
              <div className="rounded-lg border bg-card/60 p-3" style={{ borderLeft: `3px solid ${COLORS.series}`, borderRadius: 0 }}>
                <p className="text-xs text-muted-foreground">Recovery after load decreased</p>
                <p className="mt-0.5 text-lg font-semibold">{a.recovery?.recovered ? (a.recovery.seconds ? `${a.recovery.seconds} s` : "Immediate") : a.recovery?.measured ? "Didn't recover" : "Not measured"}</p>
                <p className="text-xs text-muted-foreground">{a.recovery?.note}</p>
              </div>
            </div>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <LineChart title="p95 latency as load increases" xLabel="Virtual users" yLabel="p95 latency (ms)" unit=" ms" bands={vuBands}
              series={[{ name: "p95 latency", color: COLORS.series, points: run.steps.map((x) => ({ x: x.vus, y: x.p95_ms })) }]} />
            <LineChart title="Throughput as load increases" xLabel="Virtual users" yLabel="Requests per second" bands={vuBands}
              series={[{ name: "Requests per second", color: COLORS.series, points: run.steps.map((x) => ({ x: x.vus, y: x.rps })) }]} />
          </div>
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-sm tabular-nums">
              <thead className="bg-muted/50 text-left text-muted-foreground">
                <tr>{["Step", "Users", "Req/s", "p50", "p95", "p99", "Errors", "Server CPU", "Zone", "Why"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y">
                {run.steps.map((x) => (
                  <tr key={x.index}>
                    <td className="px-3 py-1.5">{x.index + 1}</td><td className="px-3 py-1.5">{x.vus}</td><td className="px-3 py-1.5">{n(x.rps, "", 0)}</td>
                    <td className="px-3 py-1.5">{n(x.p50_ms)}</td><td className="px-3 py-1.5">{n(x.p95_ms)}</td><td className="px-3 py-1.5">{n(x.p99_ms)}</td>
                    <td className="px-3 py-1.5">{x.error_pct}%</td><td className="px-3 py-1.5">{n(x.target_cpu_pct, "%", 0)}</td>
                    <td className="px-3 py-1.5">
                      <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-full" style={{ background: ZONE_STYLE[x.zone].color }} />{ZONE_STYLE[x.zone].label}</span>
                    </td>
                    <td className="px-3 py-1.5 text-xs text-muted-foreground">{x.reasons.join("; ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <LineChart title="Requests per second" xLabel="Seconds" yLabel="Requests/s" bands={timeBands}
          series={[{ name: "Requests per second", color: COLORS.series, points: s.map((x) => ({ x: x.t, y: x.rps })) }]} />
        <LineChart title="Response time percentiles (successful requests)" xLabel="Seconds" yLabel="Latency (ms)" unit=" ms" bands={timeBands}
          series={[
            { name: "p50", color: COLORS.latency.p50, points: s.map((x) => ({ x: x.t, y: x.p50_ms })) },
            { name: "p95", color: COLORS.latency.p95, points: s.map((x) => ({ x: x.t, y: x.p95_ms })) },
            { name: "p99", color: COLORS.latency.p99, points: s.map((x) => ({ x: x.t, y: x.p99_ms })) },
          ]} />
        <LineChart title="Successful and failed requests per second" xLabel="Seconds" yLabel="Requests"
          series={[
            { name: "Succeeded", color: COLORS.series, points: s.map((x) => ({ x: x.t, y: x.ok })) },
            { name: "Failed", color: COLORS.status.critical, points: s.map((x) => ({ x: x.t, y: x.failed })) },
          ]} />
        <LineChart title="Test server CPU (% of one core)" xLabel="Seconds" yLabel="CPU %" unit="%"
          series={[{ name: "Server CPU", color: COLORS.series, points: s.map((x) => ({ x: x.t, y: x.target_cpu_pct })) }]} />
        <LineChart title="Test server memory (MB)" xLabel="Seconds" yLabel="Memory (MB)" unit=" MB"
          series={[{ name: "Server memory", color: COLORS.series, points: mem }]} />
        <LineChart title="Load generator CPU (% of one core)" xLabel="Seconds" yLabel="CPU %" unit="%"
          series={[{ name: "Generator CPU", color: COLORS.series, points: s.map((x) => ({ x: x.t, y: x.engine_cpu_pct })) }]} />
      </div>

      {run.endpoints.length > 0 && (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm tabular-nums">
            <thead className="bg-muted/50 text-left text-muted-foreground">
              <tr>{["Endpoint", "Requests", "Failed", "p50", "p95", "p99"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y">
              {run.endpoints.map((e) => (
                <tr key={e.path}><td className="px-3 py-1.5 font-mono text-xs">{e.path}</td><td className="px-3 py-1.5">{e.requests.toLocaleString()}</td>
                  <td className="px-3 py-1.5">{e.failed.toLocaleString()}</td><td className="px-3 py-1.5">{n(e.p50_ms, " ms")}</td>
                  <td className="px-3 py-1.5">{n(e.p95_ms, " ms")}</td><td className="px-3 py-1.5">{n(e.p99_ms, " ms")}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {totals && Object.keys(totals.errors).length > 0 && (
        <p className="text-sm text-muted-foreground">Errors by type: {Object.entries(totals.errors).map(([k, v]) => `${k} ${v.toLocaleString()}`).join(" · ")}</p>
      )}
      {a && <Findings findings={a.findings} recommendations={a.recommendations} />}
    </div>
  );
}
