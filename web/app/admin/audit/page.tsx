import { createClient } from "@/lib/supabase/server";
import { ok } from "@/lib/supabase/ok";

const dateFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "long", timeZone: "UTC" });

export default async function AuditPage() {
  const db = await createClient();
  const rows = ok(await db
    .from("audit_log")
    .select("id, created_at, actor_id, org_id, action, entity, entity_id, metadata, ip")
    .order("created_at", { ascending: false })
    .limit(200));
  const actorIds = [...new Set((rows ?? []).map((r) => r.actor_id).filter((x): x is string => !!x))];
  const profiles = actorIds.length
    ? ok(await db.from("profiles").select("id, email").in("id", actorIds))
    : [];
  const emailOf = new Map((profiles ?? []).map((p) => [p.id, p.email]));
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
      <p className="text-sm text-muted-foreground">Latest 200 entries. Entries can&apos;t be edited or deleted.</p>
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-muted-foreground"><tr><th className="px-3 py-2 font-medium">When</th><th className="px-3 py-2 font-medium">Who</th><th className="px-3 py-2 font-medium">Action</th><th className="px-3 py-2 font-medium">Details</th></tr></thead>
          <tbody className="divide-y">
            {rows?.map((r) => (
              <tr key={r.id} className="align-top">
                <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{dateFmt.format(new Date(r.created_at))}</td>
                <td className="px-3 py-2">{r.actor_id ? emailOf.get(r.actor_id) ?? r.actor_id : "system (worker)"}{r.ip ? <div className="text-xs text-muted-foreground">{String(r.ip)}</div> : null}</td>
                <td className="px-3 py-2 font-mono text-xs">{r.action}</td>
                <td className="px-3 py-2 font-mono text-xs break-all text-muted-foreground">{JSON.stringify(r.metadata)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
