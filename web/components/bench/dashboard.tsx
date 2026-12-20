"use client";

import { OctagonX, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { benchApi, reportUrl } from "@/components/bench/api";
import { BreakingForm, LoadForm } from "@/components/bench/forms";
import { PqcView } from "@/components/bench/pqc-view";
import { RunView } from "@/components/bench/run-view";
import { Button } from "@/components/ui/button";
import type { BreakingPointConfig, LabStatus, LoadConfig, PqcRun, PqcSummary, TestRun, TestSummary } from "@/lib/bench/types";
import { cn } from "@/lib/utils";

type Tab = "load" | "breaking" | "pqc" | "history";
const TABS: { id: Tab; label: string }[] = [
  { id: "load", label: "Load test" },
  { id: "breaking", label: "Breaking point" },
  { id: "pqc", label: "PQC benchmark" },
  { id: "history", label: "History and reports" },
];
const dateFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

export function BenchDashboard() {
  const [status, setStatus] = useState<LabStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("breaking");
  const [run, setRun] = useState<TestRun | null>(null);
  const [pqc, setPqc] = useState<PqcRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const [history, setHistory] = useState<{ tests: TestSummary[]; pqc: PqcSummary[] }>({ tests: [], pqc: [] });
  // Latest run for the polling callbacks, which shouldn't restart on every update.
  const runRef = useRef<TestRun | null>(null);
  useEffect(() => {
    runRef.current = run;
  }, [run]);

  const loadStatus = useCallback(async () => {
    try {
      const s = await benchApi<LabStatus>("status");
      setStatus(s);
      setStatusError(null);
      // Pick up a run started elsewhere (another tab, or before a page reload).
      if (s.current_test && runRef.current?.id !== s.current_test.id) {
        setRun(await benchApi<TestRun>(`tests/${s.current_test.id}`));
      }
      if (s.current_pqc) setPqc((p) => (p?.id === s.current_pqc!.id ? p : { id: s.current_pqc!.id, status: "running" } as PqcRun));
    } catch (e) {
      setStatusError((e as Error).message);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const [tests, p] = await Promise.all([benchApi<TestSummary[]>("tests"), benchApi<PqcSummary[]>("pqc")]);
      setHistory({ tests, pqc: p });
    } catch {
      /* status banner already shows connectivity problems */
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load from an external service
    loadStatus();
    loadHistory();
    const t = setInterval(loadStatus, 3000);
    return () => clearInterval(t);
  }, [loadStatus, loadHistory]);

  // Live updates: once a second while a test runs, fetching only the new seconds.
  const runId = run?.id;
  const runLive = run?.status === "running";
  useEffect(() => {
    if (!runId || !runLive) return;
    let cancelled = false;
    const tick = async () => {
      const cur = runRef.current;
      if (!cur) return;
      const since = (cur.snapshots.at(-1)?.t ?? -1) + 1;
      try {
        const next = await benchApi<TestRun>(`tests/${runId}?since=${since}`);
        if (cancelled) return;
        setRun((prev) => {
          if (!prev || prev.id !== next.id) return next;
          const seen = new Set(prev.snapshots.map((x) => x.t));
          return { ...next, snapshots: [...prev.snapshots, ...next.snapshots.filter((x) => !seen.has(x.t))] };
        });
        if (next.status !== "running") {
          setStopping(false);
          loadHistory();
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    };
    const t = setInterval(tick, 1000);
    return () => { cancelled = true; clearInterval(t); };
  }, [runId, runLive, loadHistory]);

  const pqcId = pqc?.id;
  const pqcLive = pqc?.status === "running";
  useEffect(() => {
    if (!pqcId || !pqcLive) return;
    const t = setInterval(async () => {
      try {
        const next = await benchApi<PqcRun>(`pqc/${pqcId}`);
        setPqc(next);
        if (next.status !== "running") { setStopping(false); loadHistory(); }
      } catch (e) {
        setError((e as Error).message);
      }
    }, 2000);
    return () => clearInterval(t);
  }, [pqcId, pqcLive, loadHistory]);

  async function startTest(cfg: LoadConfig | BreakingPointConfig) {
    setError(null);
    try {
      const r = await benchApi<TestRun>("tests", { method: "POST", body: cfg });
      setRun(r);
      loadStatus();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function startPqc(body: { seconds_per_algorithm: number; seconds_per_handshake_test: number }) {
    setError(null);
    try {
      setPqc(await benchApi<PqcRun>("pqc", { method: "POST", body }));
      loadStatus();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function emergencyStop() {
    setStopping(true);
    try {
      await benchApi("emergency-stop", { method: "POST" });
    } catch (e) {
      setError((e as Error).message);
      setStopping(false);
    }
    loadStatus();
  }

  async function stopRun() {
    if (!run) return;
    setStopping(true);
    try {
      await benchApi(`tests/${run.id}/stop`, { method: "POST" });
    } catch (e) {
      setError((e as Error).message);
      setStopping(false);
    }
  }

  async function view(kind: "test" | "pqc", id: string) {
    setError(null);
    try {
      if (kind === "test") {
        setRun(await benchApi<TestRun>(`tests/${id}`));
        setTab("load");
      } else {
        setPqc(await benchApi<PqcRun>(`pqc/${id}`));
        setTab("pqc");
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const busy = !!status?.busy || runLive || pqcLive;
  const latestPqcId = pqc && pqc.status !== "running" ? pqc.id : history.pqc.find((p) => p.status === "completed")?.id ?? null;
  const latestTestId = run && run.status !== "running" ? run.id : null;

  return (
    <div className="space-y-6">
      {/* Always visible while anything runs: one click stops every test and benchmark. */}
      <div className="sticky top-0 z-20 -mx-4 flex flex-wrap items-center gap-3 border-b bg-background/85 px-4 py-3 backdrop-blur">
        <div className="mr-auto text-sm">
          {statusError ? <span className="text-red-400">{statusError}</span> : status ? (
            <span className="text-muted-foreground">
              Test server <span className="font-mono">{status.target.url}</span>{" "}
              {status.target.reachable
                ? <span className="text-emerald-400">reachable</span>
                : <span className="text-red-400">not reachable{status.target.error ? `: ${status.target.error}` : ""}</span>}
              {status.target.metrics?.cpu_limit_cores && ` · limited to ${status.target.metrics.cpu_limit_cores} CPU core`}
              {status.target.metrics?.mem_limit_bytes && `, ${(status.target.metrics.mem_limit_bytes / 1e6).toFixed(0)} MB`}
              {busy && <span className="ml-2 font-medium text-foreground">· Test running</span>}
            </span>
          ) : <span className="text-muted-foreground">Connecting to the bench service…</span>}
        </div>
        {runLive && (
          <Button variant="outline" onClick={stopRun} disabled={stopping}><Square aria-hidden className="size-4" />Stop test</Button>
        )}
        <Button onClick={emergencyStop} disabled={!busy || stopping}
          className="bg-red-600 text-white hover:bg-red-500 disabled:bg-red-900/60" aria-describedby="estop-help">
          <OctagonX aria-hidden className="size-4" />{stopping ? "Stopping…" : "Emergency stop"}
        </Button>
        <span id="estop-help" className="sr-only">Immediately stops every running load test and benchmark and cancels in-flight requests.</span>
      </div>

      {error && <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</p>}

      <div role="tablist" aria-label="Lab sections" className="flex flex-wrap gap-1 rounded-xl border bg-card/60 p-1">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={cn("rounded-lg px-4 py-2 text-sm", tab === t.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
            {t.label}
          </button>
        ))}
      </div>

      {status && tab === "load" && (
        <section className="space-y-6">
          <div className="rounded-xl border bg-card/60 p-5"><LoadForm status={status} busy={busy} onStart={startTest} /></div>
          {run && <RunView run={run} pqcId={latestPqcId} />}
        </section>
      )}
      {status && tab === "breaking" && (
        <section className="space-y-6">
          <div className="rounded-xl border bg-card/60 p-5"><BreakingForm status={status} busy={busy} onStart={startTest} /></div>
          {run && <RunView run={run} pqcId={latestPqcId} />}
        </section>
      )}
      {status && tab === "pqc" && <PqcSection busy={busy} onStart={startPqc} pqc={pqc} testId={latestTestId} />}
      {tab === "history" && <History history={history} onView={view} />}
    </div>
  );
}

function PqcSection({ busy, onStart, pqc, testId }: { busy: boolean; onStart: (b: { seconds_per_algorithm: number; seconds_per_handshake_test: number }) => void; pqc: PqcRun | null; testId: string | null }) {
  const [alg, setAlg] = useState(2);
  const [hs, setHs] = useState(3);
  const est = 32 * alg + 8 * (hs + 1) + 10;
  return (
    <section className="space-y-6">
      <form className="space-y-4 rounded-xl border bg-card/60 p-5" onSubmit={(e) => { e.preventDefault(); onStart({ seconds_per_algorithm: alg, seconds_per_handshake_test: hs }); }}>
        <p className="text-sm text-muted-foreground">
          Compares classical cryptography (X25519, ECDH, ECDSA, Ed25519, RSA) with post-quantum ML-KEM, ML-DSA and SLH-DSA, then runs full
          TLS 1.3 handshakes on loopback for classical, hybrid and pure post-quantum key exchange with ECDSA and ML-DSA certificates.
          Everything runs inside the bench container with its own OpenSSL.
        </p>
        <div className="flex flex-wrap items-end gap-4">
          <label className="space-y-1.5 text-sm"><span className="block font-medium">Seconds per algorithm operation</span>
            <input type="number" min={1} max={10} value={alg} onChange={(e) => setAlg(Math.max(1, Math.min(10, Number(e.target.value) || 1)))} className="h-9 w-24 rounded-lg border border-input bg-input/30 px-2" /></label>
          <label className="space-y-1.5 text-sm"><span className="block font-medium">Seconds per handshake configuration</span>
            <input type="number" min={1} max={15} value={hs} onChange={(e) => setHs(Math.max(1, Math.min(15, Number(e.target.value) || 1)))} className="h-9 w-24 rounded-lg border border-input bg-input/30 px-2" /></label>
          <Button type="submit" disabled={busy} className="h-10 px-5">Run PQC benchmark</Button>
          <span className="text-sm text-muted-foreground">About {Math.round(est / 60)} min {est % 60} s. Longer runs give steadier numbers.</span>
        </div>
      </form>
      {pqc && pqc.primitives ? <PqcView run={pqc} testId={testId} /> : pqc && <p className="text-sm text-muted-foreground">Benchmark running…</p>}
    </section>
  );
}

function History({ history, onView }: { history: { tests: TestSummary[]; pqc: PqcSummary[] }; onView: (k: "test" | "pqc", id: string) => void }) {
  const n = (v: number | null, u = "") => (v === null ? "—" : `${v.toLocaleString("en-US", { maximumFractionDigits: 1 })}${u}`);
  return (
    <section className="space-y-6">
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm tabular-nums">
          <caption className="px-3 py-2 text-left font-medium">Load and breaking-point tests</caption>
          <thead className="bg-muted/50 text-left text-muted-foreground">
            <tr>{["Started (UTC)", "Type", "Status", "Requests", "Avg req/s", "p95", "Errors", "Max stable", ""].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y">
            {history.tests.map((t) => (
              <tr key={t.id}>
                <td className="px-3 py-1.5">{dateFmt.format(new Date(t.started_at))}</td>
                <td className="px-3 py-1.5">{t.kind === "breaking_point" ? "Breaking point" : "Load test"}</td>
                <td className="px-3 py-1.5">{t.status}</td><td className="px-3 py-1.5">{n(t.requests)}</td><td className="px-3 py-1.5">{n(t.rps_avg)}</td>
                <td className="px-3 py-1.5">{n(t.p95_ms, " ms")}</td><td className="px-3 py-1.5">{n(t.error_pct, "%")}</td><td className="px-3 py-1.5">{n(t.max_stable_rps, " req/s")}</td>
                <td className="px-3 py-1.5 whitespace-nowrap">
                  <button className="underline" onClick={() => onView("test", t.id)}>View</button>{" · "}
                  <a className="underline" href={reportUrl(t.id, null)}>Report</a>
                </td>
              </tr>
            ))}
            {!history.tests.length && <tr><td colSpan={9} className="px-3 py-6 text-center text-muted-foreground">No tests yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <caption className="px-3 py-2 text-left font-medium">PQC benchmarks</caption>
          <thead className="bg-muted/50 text-left text-muted-foreground"><tr>{["Started (UTC)", "Status", "Handshake configurations", ""].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
          <tbody className="divide-y">
            {history.pqc.map((p) => (
              <tr key={p.id}>
                <td className="px-3 py-1.5">{dateFmt.format(new Date(p.started_at))}</td><td className="px-3 py-1.5">{p.status}</td><td className="px-3 py-1.5">{p.handshakes}</td>
                <td className="px-3 py-1.5 whitespace-nowrap"><button className="underline" onClick={() => onView("pqc", p.id)}>View</button>{" · "}<a className="underline" href={reportUrl(null, p.id)}>Report</a></td>
              </tr>
            ))}
            {!history.pqc.length && <tr><td colSpan={4} className="px-3 py-6 text-center text-muted-foreground">No benchmarks yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
