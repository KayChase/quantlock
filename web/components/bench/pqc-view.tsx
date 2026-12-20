"use client";

import { Download } from "lucide-react";
import { BarList } from "@/components/bench/charts";
import { reportUrl } from "@/components/bench/api";
import { Findings } from "@/components/bench/run-view";
import { buttonVariants } from "@/components/ui/button";
import { COLORS, type PqcRun } from "@/lib/bench/types";

const OP_LABEL: Record<string, string> = {
  keygen: "Key generation", encaps: "Encapsulation (client side)", decaps: "Decapsulation (server side)",
  derive: "Shared-secret derivation", sign: "Signing (server, every handshake)", verify: "Verification (client)",
};
const famColor = (f: string) => (f === "classical" ? COLORS.classical : COLORS.postQuantum);
const famLabel = (f: string) => (f === "classical" ? "Classical" : "Post-quantum or hybrid");

export function PqcView({ run, testId }: { run: PqcRun; testId: string | null }) {
  const live = run.status === "running";
  const hs = run.handshakes.filter((h) => h.available);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">PQC benchmark <span className="font-mono text-sm text-muted-foreground">{run.id}</span></h2>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {live ? `Running · ${run.primitives.length} algorithm measurements and ${run.handshakes.length} handshake configurations so far`
              : `${run.status[0].toUpperCase() + run.status.slice(1)}${run.stop_reason ? ` · ${run.stop_reason}` : ""}`}
            {run.openssl_version && ` · ${run.openssl_version.split(" (")[0]}`}
          </p>
        </div>
        {!live && (
          <a className={buttonVariants({ variant: "outline" })} href={reportUrl(testId, run.id)}><Download aria-hidden className="size-4" />Report (HTML)</a>
        )}
      </div>

      {hs.length > 0 && (
        <>
          <BarList title="Full TLS 1.3 handshakes per second (higher is better)" unit="/s"
            rows={hs.map((h) => ({ label: h.label, value: h.handshakes_per_sec ?? 0, color: famColor(h.group_kind === "classical" ? "classical" : "pq"), group: famLabel(h.group_kind === "classical" ? "classical" : "pq") }))} />
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-sm tabular-nums">
              <thead className="bg-muted/50 text-left text-muted-foreground">
                <tr>{["Key exchange + certificate", "Handshakes/s", "Mean time", "Client sent", "Client received", "Negotiated", "Signature"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y">
                {run.handshakes.map((h) => h.available ? (
                  <tr key={h.label}>
                    <td className="px-3 py-1.5">{h.label}</td><td className="px-3 py-1.5">{h.handshakes_per_sec?.toLocaleString()}</td>
                    <td className="px-3 py-1.5">{h.mean_ms?.toFixed(3)} ms</td><td className="px-3 py-1.5">{h.client_hello_bytes?.toLocaleString()} B</td>
                    <td className="px-3 py-1.5">{h.server_bytes?.toLocaleString()} B</td><td className="px-3 py-1.5 font-mono text-xs">{h.negotiated_group}</td>
                    <td className="px-3 py-1.5 font-mono text-xs">{h.signature_type}</td>
                  </tr>
                ) : (
                  <tr key={h.label}><td className="px-3 py-1.5">{h.label}</td><td colSpan={6} className="px-3 py-1.5 text-muted-foreground">Not available: {h.error}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {(["key_exchange", "signature"] as const).map((kind) => {
        const prims = run.primitives.filter((p) => p.kind === kind);
        if (!prims.length) return null;
        return (
          <section key={kind} className="space-y-3">
            <h3 className="font-medium">{kind === "key_exchange" ? "Key exchange algorithms" : "Signature algorithms"} <span className="text-sm font-normal text-muted-foreground">(operations per second, one CPU core)</span></h3>
            <div className="grid gap-4 lg:grid-cols-2">
              {[...new Set(prims.map((p) => p.op))].map((op) => (
                <BarList key={op} title={OP_LABEL[op] ?? op} unit="/s"
                  rows={prims.filter((p) => p.op === op).map((p) => ({ label: p.algorithm, value: p.ops_per_sec, color: famColor(p.family), group: famLabel(p.family) }))} />
              ))}
            </div>
          </section>
        );
      })}
      {!live && <Findings findings={run.findings} recommendations={run.recommendations} />}
    </div>
  );
}
