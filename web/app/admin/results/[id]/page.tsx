import Link from "next/link";
import { PageLoading } from "@/components/states/page-loading";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PostureChip, toPosture } from "@/components/assets/posture-chip";
import { createClient } from "@/lib/supabase/server";
import { allOk } from "@/lib/supabase/ok";

export default function ResultPage({ params }: PageProps<"/admin/results/[id]">) {
  return (
    <Suspense fallback={<PageLoading label="Loading…" />}>
      {params.then(({ id }) => <Result id={id} />)}
    </Suspense>
  );
}

async function Result({ id }: { id: string }) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = await createClient();
  const [r, evidence] = await allOk([
    db.from("scan_results").select("id, org_id, hostname, port, protocol, status, posture, checked_at, scanner_version, openssl_version, result, organizations(name)").eq("id", id).maybeSingle(),
    db.from("scan_evidence").select("id, check_name, command, raw_output").eq("result_id", id).order("created_at"),
  ]);
  if (!r) notFound();
  return (
    <div className="space-y-8">
      <header>
        {r.org_id && <Link href={`/admin/orgs/${r.org_id}`} className="text-sm text-muted-foreground hover:underline">← {r.organizations?.name}</Link>}
        <h1 className="mt-1 font-mono text-xl font-semibold break-all">{r.hostname}:{r.port} ({r.protocol})</h1>
        <p className="mt-2 flex items-center gap-3 text-sm text-muted-foreground">
          <PostureChip posture={toPosture(r.posture)} /> {r.status} · {new Date(r.checked_at).toISOString()} · scanner {r.scanner_version} · {r.openssl_version}
        </p>
      </header>
      <details>
        <summary className="cursor-pointer text-sm font-medium">Parsed result (JSON)</summary>
        <pre className="mt-2 max-h-[32rem] overflow-auto rounded-lg bg-muted p-3 text-xs">{JSON.stringify(r.result, null, 2)}</pre>
      </details>
      <section>
        <h2 className="mb-3 text-lg font-semibold">Raw evidence ({evidence?.length ?? 0})</h2>
        <div className="space-y-3">
          {evidence?.map((e) => (
            <details key={e.id} className="rounded-lg border p-3">
              <summary className="cursor-pointer text-sm"><span className="font-medium">{e.check_name}</span> <span className="font-mono text-xs text-muted-foreground break-all">{e.command}</span></summary>
              <pre className="mt-2 max-h-96 overflow-auto rounded bg-muted p-2 text-xs whitespace-pre-wrap break-all">{e.raw_output}</pre>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
