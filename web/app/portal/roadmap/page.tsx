import type { Metadata } from "next";
import { PageLoading } from "@/components/states/page-loading";
import { Suspense } from "react";
import { RoadmapList, type RoadmapRow } from "@/components/assessment/roadmap-list";
import { assessAndSnapshot } from "@/lib/assessment/load";
import { currentOrg } from "@/lib/portal";
import { createClient } from "@/lib/supabase/server";
import { ok } from "@/lib/supabase/ok";

export const metadata: Metadata = { title: "Roadmap" };
const dateFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

export default function RoadmapPage({ searchParams }: PageProps<"/portal/roadmap">) {
  return (
    <Suspense fallback={<PageLoading label="Loading…" />}>
      {searchParams.then((sp) => <Content orgParam={typeof sp.org === "string" ? sp.org : undefined} />)}
    </Suspense>
  );
}

async function Content({ orgParam }: { orgParam?: string }) {
  const { current } = await currentOrg(orgParam);
  if (!current) return <p className="text-muted-foreground">Your account isn&apos;t linked to an organization yet.</p>;
  await assessAndSnapshot(current.orgId); // make sure the roadmap reflects the latest scan and answers
  const data = ok(await (await createClient())
    .from("roadmap_items")
    .select("id, title, why, owner, effort, priority, technical_detail, status, active, resolved_at")
    .eq("org_id", current.orgId).order("sort_order"));
  const active = (data ?? []).filter((i) => i.active) as RoadmapRow[];
  // Only items a scan or answer actually resolved; regrouped ones (resolved_at null) aren't fixes.
  const resolved = (data ?? []).filter((i) => !i.active && i.resolved_at) as RoadmapRow[];
  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Your roadmap</h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          In order: what to do first is at the top. Update the status as you go; our next scan confirms what&apos;s fixed.
        </p>
      </header>
      {active.length ? <RoadmapList items={active} editable /> : <p className="text-muted-foreground">Nothing to do right now.</p>}
      {resolved.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">Done (confirmed)</h2>
          <ul className="space-y-1 text-sm text-muted-foreground">
            {resolved.map((r) => (
              <li key={r.id}>✓ {r.title}{r.resolved_at ? `, confirmed ${dateFmt.format(new Date(r.resolved_at))}` : ""}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
