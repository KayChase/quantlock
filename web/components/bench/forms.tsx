"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { BreakingPointConfig, Intensity, LabStatus, LoadConfig } from "@/lib/bench/types";

const INTENSITY_HELP: Record<Intensity, string> = {
  light: "each user pauses about 1 s between requests",
  moderate: "about 250 ms between requests",
  heavy: "about 50 ms between requests",
  extreme: "no pause: next request as soon as the last one returns",
};

const selectCls = "h-9 w-full rounded-lg border border-input bg-input/30 px-2 text-sm";

function Num({ id, label, value, onChange, min, max, step = 1, help, suffix }: {
  id: string; label: string; value: number | ""; onChange: (v: number | "") => void; min: number; max: number; step?: number; help?: string; suffix?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}{suffix && <span className="font-normal text-muted-foreground"> ({suffix})</span>}</Label>
      <Input id={id} type="number" inputMode="numeric" min={min} max={max} step={step} value={value} className="h-9"
        onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))} aria-describedby={help ? `${id}-h` : undefined} />
      {help && <p id={`${id}-h`} className="text-xs text-muted-foreground">{help}</p>}
    </div>
  );
}

function Endpoints({ status, value, onChange }: { status: LabStatus; value: Record<string, number>; onChange: (v: Record<string, number>) => void }) {
  return (
    <fieldset className="space-y-2 rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">Traffic mix (relative weights, 0 = off)</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {Object.entries(status.endpoints).map(([path, desc]) => (
          <label key={path} className="flex items-center gap-3 text-sm">
            <Input type="number" min={0} max={100} value={value[path] ?? 0} className="h-8 w-16"
              onChange={(e) => onChange({ ...value, [path]: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} aria-label={`Weight for ${path}`} />
            <span><span className="font-mono text-xs">{path}</span><span className="block text-xs text-muted-foreground">{desc}</span></span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function IntensitySelect({ id, value, onChange }: { id: string; value: Intensity; onChange: (v: Intensity) => void }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Testing intensity</Label>
      <select id={id} className={selectCls} value={value} onChange={(e) => onChange(e.target.value as Intensity)}>
        {(Object.keys(INTENSITY_HELP) as Intensity[]).map((k) => <option key={k} value={k}>{k[0].toUpperCase() + k.slice(1)}</option>)}
      </select>
      <p className="text-xs text-muted-foreground">{INTENSITY_HELP[value]}</p>
    </div>
  );
}

const clean = (w: Record<string, number>) => Object.fromEntries(Object.entries(w).filter(([, v]) => v > 0));

export function LoadForm({ status, busy, onStart }: { status: LabStatus; busy: boolean; onStart: (c: LoadConfig) => void }) {
  const L = status.limits;
  const [vus, setVus] = useState<number | "">(20);
  const [duration, setDuration] = useState<number | "">(30);
  const [ramp, setRamp] = useState<number | "">(5);
  const [rate, setRate] = useState<number | "">("");
  const [intensity, setIntensity] = useState<Intensity>("heavy");
  const [timeout, setTimeoutMs] = useState<number | "">(5000);
  const [endpoints, setEndpoints] = useState<Record<string, number>>({ "/static": 40, "/api/items": 40, "/api/compute": 10, "/api/io": 10 });
  return (
    <form className="space-y-4" onSubmit={(e) => {
      e.preventDefault();
      onStart({ mode: "load", vus: Number(vus), duration_s: Number(duration), ramp_up_s: Number(ramp), rate_limit_rps: rate === "" ? null : Number(rate),
        intensity, endpoints: clean(endpoints), timeout_ms: Number(timeout) });
    }}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Num id="vus" label="Virtual users" value={vus} onChange={setVus} min={1} max={L.max_vus} help={`1 to ${L.max_vus}`} />
        <Num id="dur" label="Duration" suffix="seconds" value={duration} onChange={setDuration} min={5} max={L.max_duration_s} help={`5 to ${L.max_duration_s}`} />
        <Num id="ramp" label="Ramp-up" suffix="seconds" value={ramp} onChange={setRamp} min={0} max={120} help="Users are added gradually over this time" />
        <Num id="rate" label="Request rate cap" suffix="req/s, optional" value={rate} onChange={setRate} min={1} max={L.max_rps} help={`Blank for no cap; at most ${L.max_rps.toLocaleString()}`} />
        <IntensitySelect id="int" value={intensity} onChange={setIntensity} />
        <Num id="to" label="Request timeout" suffix="ms" value={timeout} onChange={setTimeoutMs} min={100} max={L.max_timeout_s * 1000} />
      </div>
      <Endpoints status={status} value={endpoints} onChange={setEndpoints} />
      <Button type="submit" disabled={busy} className="h-10 px-5">Start load test</Button>
    </form>
  );
}

export function BreakingForm({ status, busy, onStart }: { status: LabStatus; busy: boolean; onStart: (c: BreakingPointConfig) => void }) {
  const L = status.limits;
  const [c, setC] = useState({
    start_vus: 5, step_vus: 10, step_duration_s: 10, max_vus: 150, timeout_ms: 5000, degradation_factor: 2, critical_factor: 5,
    latency_slo_ms: 1000, error_degraded_pct: 1, error_critical_pct: 5, recovery_s: 30, stop_after_critical_steps: 1,
  });
  const [intensity, setIntensity] = useState<Intensity>("extreme");
  const [endpoints, setEndpoints] = useState<Record<string, number>>({ "/static": 30, "/api/items": 30, "/api/compute": 25, "/api/io": 15 });
  const set = (k: keyof typeof c) => (v: number | "") => setC({ ...c, [k]: v === "" ? 0 : v });
  const steps = c.max_vus > c.start_vus && c.step_vus > 0 ? Math.ceil((c.max_vus - c.start_vus) / c.step_vus) + 1 : 0;
  const planned = steps * c.step_duration_s + c.recovery_s;
  const tooLong = planned > L.max_breaking_point_s;
  return (
    <form className="space-y-4" onSubmit={(e) => {
      e.preventDefault();
      onStart({ mode: "breaking_point", ...c, intensity, endpoints: clean(endpoints) });
    }}>
      <p className="text-sm text-muted-foreground">
        Load rises in steps. Each step is classified as stable, degraded or critical against the first step, then load drops back
        to the starting level to measure recovery.
      </p>
      <div className="grid gap-4 sm:grid-cols-4">
        <Num id="sv" label="Start with" suffix="users" value={c.start_vus} onChange={set("start_vus")} min={1} max={100} />
        <Num id="st" label="Add per step" suffix="users" value={c.step_vus} onChange={set("step_vus")} min={1} max={200} />
        <Num id="sd" label="Step length" suffix="seconds" value={c.step_duration_s} onChange={set("step_duration_s")} min={5} max={60} />
        <Num id="mv" label="Up to" suffix="users" value={c.max_vus} onChange={set("max_vus")} min={2} max={L.max_vus} />
        <IntensitySelect id="bint" value={intensity} onChange={setIntensity} />
        <Num id="rs" label="Recovery window" suffix="seconds" value={c.recovery_s} onChange={set("recovery_s")} min={10} max={120} />
        <Num id="sac" label="Steps after critical" value={c.stop_after_critical_steps} onChange={set("stop_after_critical_steps")} min={0} max={5}
          help="Stops early once the server is clearly past its limit" />
        <Num id="bto" label="Request timeout" suffix="ms" value={c.timeout_ms} onChange={set("timeout_ms")} min={100} max={L.max_timeout_s * 1000} />
      </div>
      <details className="rounded-lg border p-3">
        <summary className="cursor-pointer text-sm font-medium">Thresholds</summary>
        <div className="mt-3 grid gap-4 sm:grid-cols-3">
          <Num id="df" label="Degraded at" suffix="x baseline p95" value={c.degradation_factor} onChange={set("degradation_factor")} min={1.1} max={20} step={0.1} />
          <Num id="cf" label="Critical at" suffix="x baseline p95" value={c.critical_factor} onChange={set("critical_factor")} min={1.2} max={50} step={0.1} />
          <Num id="slo" label="Latency limit" suffix="ms p95, critical" value={c.latency_slo_ms} onChange={set("latency_slo_ms")} min={10} max={10000} />
          <Num id="ed" label="Degraded at" suffix="% errors" value={c.error_degraded_pct} onChange={set("error_degraded_pct")} min={0} max={50} step={0.5} />
          <Num id="ec" label="Critical at" suffix="% errors" value={c.error_critical_pct} onChange={set("error_critical_pct")} min={0} max={100} step={0.5} />
        </div>
      </details>
      <Endpoints status={status} value={endpoints} onChange={setEndpoints} />
      <p className={`text-sm ${tooLong ? "text-red-400" : "text-muted-foreground"}`}>
        {steps} steps, up to {Math.floor(planned / 60)} min {planned % 60} s
        {tooLong ? ` — over the ${L.max_breaking_point_s / 60}-minute limit. Use fewer or shorter steps.` : " if every step runs."}
      </p>
      <Button type="submit" disabled={busy || tooLong} className="h-10 px-5">Find the breaking point</Button>
    </form>
  );
}
