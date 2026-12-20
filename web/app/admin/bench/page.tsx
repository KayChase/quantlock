import type { Metadata } from "next";
import { connection } from "next/server";
import { BenchDashboard } from "@/components/bench/dashboard";
import { benchConfig } from "@/lib/bench/server";

export const metadata: Metadata = { title: "Benchmark lab" };

export default async function BenchPage() {
  await connection(); // read the environment at request time, not build time
  const enabled = benchConfig() !== null;
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Performance, resilience and PQC benchmark lab</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Load tests, breaking-point analysis and post-quantum crypto benchmarks against the project&apos;s own test
          server. All traffic stays on an isolated local network with no internet access; the lab can&apos;t be pointed
          at any other site.
        </p>
      </header>
      {enabled ? <BenchDashboard /> : (
        <div className="rounded-xl border border-dashed p-8 text-sm text-muted-foreground">
          <p className="font-medium text-foreground">The benchmark lab isn&apos;t enabled here.</p>
          <p className="mt-1">
            It runs only in local development, alongside the bench containers. Start them with{" "}
            <code className="font-mono">docker compose up -d bench bench-target</code> and set <code className="font-mono">BENCH_URL</code> and{" "}
            <code className="font-mono">BENCH_API_TOKEN</code> for the web app.
          </p>
        </div>
      )}
    </div>
  );
}
