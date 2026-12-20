import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { allOk } from "@/lib/supabase/ok";

const dateFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "long", timeZone: "UTC" });

export default async function ClientsPage() {
  const db = await createClient();
  const [orgs, jobs, alerts, scores, newRequests] = await allOk([
    db.from("organizations").select("id, name, sector, domains(count)").order("name"),
    db.from("scan_jobs").select("org_id, finished_at").eq("kind", "org_full").eq("status", "succeeded").not("org_id", "is", null),
    db.from("alerts").select("org_id").is("read_at", null),
    db.from("scores").select("org_id, score, computed_at").order("computed_at", { ascending: false }),
    db.from("audit_requests").select("id").eq("status", "new"),
  ]);
  const latestScore = new Map<string, number | null>();
  for (const s of scores ?? []) if (!latestScore.has(s.org_id)) latestScore.set(s.org_id, s.score === null ? null : Number(s.score));
  const lastScan = new Map<string, string>();
  for (const j of jobs ?? []) {
    if (j.org_id && j.finished_at && (!lastScan.get(j.org_id) || j.finished_at > lastScan.get(j.org_id)!)) {
      lastScan.set(j.org_id, j.finished_at);
    }
  }
  const openAlerts = new Map<string, number>();
  for (const a of alerts ?? []) openAlerts.set(a.org_id, (openAlerts.get(a.org_id) ?? 0) + 1);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Clients</h1>
        <Link href="/admin/orgs/new" className={buttonVariants()}>New client</Link>
      </div>
      {(newRequests?.length ?? 0) > 0 && (
        <Link href="/admin/requests" className="block rounded-xl border border-blue-400/40 bg-blue-500/10 px-4 py-3 text-sm hover:bg-blue-500/20">
          {newRequests!.length} new audit {newRequests!.length === 1 ? "request" : "requests"} waiting. Review them →
        </Link>
      )}
      {!orgs?.length ? (
        <p className="text-muted-foreground">No clients yet. Create one to get started.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Organization</th>
                <th className="px-4 py-2 font-medium">Sector</th>
                <th className="px-4 py-2 font-medium">Domains</th>
                <th className="px-4 py-2 font-medium">Score</th>
                <th className="px-4 py-2 font-medium">Last full scan</th>
                <th className="px-4 py-2 font-medium">Open alerts</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {orgs.map((o) => (
                <tr key={o.id}>
                  <td className="px-4 py-2"><Link href={`/admin/orgs/${o.id}`} className="font-medium underline-offset-2 hover:underline">{o.name}</Link></td>
                  <td className="px-4 py-2 text-muted-foreground">{o.sector?.replace("_", " ") ?? "—"}</td>
                  <td className="px-4 py-2">{o.domains?.[0]?.count ?? 0}</td>
                  <td className="px-4 py-2">{latestScore.has(o.id) ? latestScore.get(o.id) ?? "Not enough data" : <span className="text-muted-foreground">Not scored</span>}</td>
                  <td className="px-4 py-2 text-muted-foreground">{lastScan.get(o.id) ? dateFmt.format(new Date(lastScan.get(o.id)!)) : "Never"}</td>
                  <td className="px-4 py-2">{openAlerts.get(o.id) ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
