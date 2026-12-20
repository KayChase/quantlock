import Link from "next/link";
import { PageLoading } from "@/components/states/page-loading";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PublishButton, ReportTextForm, SendForm } from "@/components/admin/report-forms";
import { createClient } from "@/lib/supabase/server";
import { ok } from "@/lib/supabase/ok";

const dateFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "long", timeZone: "UTC" });

export default function ReportEditorPage({ params }: PageProps<"/admin/reports/[id]">) {
  return (
    <Suspense fallback={<PageLoading label="Loading…" />}>
      {params.then(({ id }) => <Editor id={id} />)}
    </Suspense>
  );
}

async function Editor({ id }: { id: string }) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = await createClient();
  const r = ok(await db.from("reports")
    .select("id, org_id, status, title, exec_summary, notes, generated_at, published_at, pdf_sha256, sent_at, sent_to, updated_at, organizations(name)")
    .eq("id", id).maybeSingle());
  if (!r) notFound();
  const members = ok(await db.from("org_members").select("user_id, role").eq("org_id", r.org_id));
  const profiles = members?.length ? ok(await db.from("profiles").select("id, email").in("id", members.map((m) => m.user_id))) : [];
  const recipients = (members ?? []).map((m) => ({ email: profiles?.find((p) => p.id === m.user_id)?.email ?? "", role: m.role })).filter((m) => m.email);
  const published = r.status === "published";

  return (
    <div className="space-y-6">
      <header>
        <Link href={`/admin/orgs/${r.org_id}`} className="text-sm text-muted-foreground hover:underline">← {r.organizations?.name}</Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{r.title}</h1>
        <p className="text-sm text-muted-foreground">
          {published ? `Published ${dateFmt.format(new Date(r.published_at!))}` : "Draft"} · data as of {r.generated_at ? dateFmt.format(new Date(r.generated_at)) : "—"}
        </p>
      </header>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,26rem)_1fr]">
        <div className="space-y-8">
          {published ? (
            <>
              <section className="space-y-2">
                <a href={`/reports/${r.id}/pdf`} className="inline-flex h-9 items-center rounded-lg border px-3 text-sm font-medium hover:bg-muted">Download PDF</a>
                <p className="font-mono text-xs break-all text-muted-foreground">SHA-256 {r.pdf_sha256}</p>
              </section>
              <section className="space-y-2">
                <h2 className="font-semibold">Send to the client</h2>
                {r.sent_at && <p className="text-sm text-muted-foreground">Last sent {dateFmt.format(new Date(r.sent_at))} to {r.sent_to?.join(", ")}.</p>}
                <SendForm id={r.id} members={recipients} />
              </section>
            </>
          ) : (
            <>
              <ReportTextForm id={r.id} title={r.title} execSummary={r.exec_summary ?? ""} notes={r.notes ?? ""} />
              <PublishButton id={r.id} />
            </>
          )}
        </div>
        <section aria-label="Preview">
          <p className="mb-2 flex flex-wrap justify-between gap-2 text-sm text-muted-foreground">
            <span>Preview (exactly what goes into the PDF; page breaks shown as gaps)</span>
            <a href={`/admin/reports/${r.id}/preview`} target="_blank" rel="noopener" className="underline">Open preview in a new tab</a>
          </p>
          {/* No sandbox attribute: it would drop the admin's session cookie. The preview response
              sandboxes itself (CSP "sandbox": no scripts, forms or navigation) and allows only
              inline styles and data: images. */}
          <iframe key={r.updated_at} src={`/admin/reports/${r.id}/preview`} title="Report preview"
            className="h-[80vh] w-full rounded-lg border bg-white" />
        </section>
      </div>
    </div>
  );
}
