import type { Metadata } from "next";
import { SECTORS, type Sector } from "@/lib/audit-request";
import { createClient } from "@/lib/supabase/server";
import { ok } from "@/lib/supabase/ok";
import { setRequestStatus } from "./actions";

export const metadata: Metadata = { title: "Audit requests" };

const dateFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const statusLabel = { new: "New", contacted: "Contacted", closed: "Closed" } as const;
const statusCls = {
  new: "bg-blue-500/20 text-blue-200",
  contacted: "bg-amber-500/20 text-amber-200",
  closed: "bg-muted text-muted-foreground",
} as const;

export default async function RequestsPage() {
  const rows = ok(await (await createClient())
    .from("audit_requests")
    .select("id, created_at, org_name, sector, website, contact_name, contact_email, role, message, status")
    .order("created_at", { ascending: false })
    .limit(200)) ?? [];
  const open = rows.filter((r) => r.status === "new").length;
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Audit requests</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          From the public &quot;Request a free audit&quot; form. {open} new. To start an audit, create the
          client and invite the contact.
        </p>
      </header>
      {!rows.length ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          No requests yet. They appear here as soon as someone submits the form.
        </p>
      ) : (
        <ul className="space-y-4">
          {rows.map((r) => (
            <li key={r.id} className="space-y-3 rounded-xl border bg-card/60 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium">{r.org_name}</p>
                  <p className="text-sm text-muted-foreground">
                    {SECTORS[r.sector as Sector] ?? r.sector}
                    {r.website ? <> · <span className="font-mono">{r.website}</span></> : null}
                    {" · "}{dateFmt.format(new Date(r.created_at))} UTC
                  </p>
                </div>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${statusCls[r.status as keyof typeof statusCls]}`}>
                  {statusLabel[r.status as keyof typeof statusLabel]}
                </span>
              </div>
              <p className="text-sm">
                {r.contact_name}{r.role ? `, ${r.role}` : ""} ·{" "}
                <a className="underline" href={`mailto:${r.contact_email}`}>{r.contact_email}</a>
              </p>
              {r.message && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{r.message}</p>}
              <form action={setRequestStatus} className="flex flex-wrap gap-2">
                <input type="hidden" name="id" value={r.id} />
                {(["contacted", "closed", "new"] as const).filter((s) => s !== r.status).map((s) => (
                  <button key={s} name="status" value={s} className="h-8 rounded-lg border px-3 text-sm hover:bg-muted">
                    Mark {statusLabel[s].toLowerCase()}
                  </button>
                ))}
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
