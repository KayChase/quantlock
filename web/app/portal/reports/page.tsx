import type { Metadata } from "next";
import { PageLoading } from "@/components/states/page-loading";
import { Suspense } from "react";
import { currentOrg } from "@/lib/portal";
import { createClient } from "@/lib/supabase/server";
import { ok } from "@/lib/supabase/ok";

export const metadata: Metadata = { title: "Reports" };
const dateFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });

export default function ReportsPage({ searchParams }: PageProps<"/portal/reports">) {
  return (
    <Suspense fallback={<PageLoading label="Loading…" />}>
      {searchParams.then((sp) => <Content orgParam={typeof sp.org === "string" ? sp.org : undefined} />)}
    </Suspense>
  );
}

async function Content({ orgParam }: { orgParam?: string }) {
  const { current } = await currentOrg(orgParam);
  if (!current) return <p className="text-muted-foreground">Your account isn&apos;t linked to an organization yet.</p>;
  // RLS returns only this org's PUBLISHED reports; drafts are never visible to clients.
  const reports = ok(await (await createClient()).from("reports")
    .select("id, title, published_at").eq("org_id", current.orgId).order("published_at", { ascending: false }));
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
        <p className="mt-2 text-muted-foreground">Your readiness reports. Each one is a snapshot from the date it was published.</p>
      </header>
      {!reports?.length ? (
        <p className="text-muted-foreground">No reports yet. Your consultant will let you know when your first one is ready.</p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {reports.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-4 px-4 py-3">
              <div className="flex-1">
                <p className="font-medium">{r.title}</p>
                <p className="text-sm text-muted-foreground">{r.published_at ? dateFmt.format(new Date(r.published_at)) : ""}</p>
              </div>
              <a href={`/reports/${r.id}/pdf`} className="inline-flex h-9 items-center rounded-lg border px-3 text-sm font-medium hover:bg-muted">Download PDF</a>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">Reports describe your security posture. Please keep them within your organization.</p>
    </div>
  );
}
