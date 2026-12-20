import type { Metadata } from "next";
import { PageLoading } from "@/components/states/page-loading";
import Link from "next/link";
import { Suspense } from "react";
import { setVendorSent } from "@/app/portal/assessment-actions";
import { CopyButton } from "@/components/portal/copy-button";
import { categoryLabels } from "@/config/questionnaire";
import { vendorEmail } from "@/lib/assessment/vendor-email";
import { currentOrg } from "@/lib/portal";
import { createClient } from "@/lib/supabase/server";
import { ok } from "@/lib/supabase/ok";

export const metadata: Metadata = { title: "Vendor questions" };

export default function VendorsPage({ searchParams }: PageProps<"/portal/vendors">) {
  return (
    <Suspense fallback={<PageLoading label="Loading…" />}>
      {searchParams.then((sp) => <Content orgParam={typeof sp.org === "string" ? sp.org : undefined} />)}
    </Suspense>
  );
}

async function Content({ orgParam }: { orgParam?: string }) {
  const { current } = await currentOrg(orgParam);
  if (!current) return <p className="text-muted-foreground">Your account isn&apos;t linked to an organization yet.</p>;
  const vendors = ok(await (await createClient())
    .from("vendors").select("id, name, category, email_marked_sent_at").eq("org_id", current.orgId).order("category").order("name"));
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Questions for your vendors</h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          Much of your risk sits with the companies you rely on. Copy each email, add your name, and send it to your contact there.
        </p>
      </header>
      {!vendors?.length ? (
        <p className="text-muted-foreground">
          No vendors yet. <Link href="/portal/questionnaire" className="underline">Fill in the questionnaire</Link> and they&apos;ll appear here.
        </p>
      ) : (
        <ul className="space-y-6">
          {vendors.map((v) => {
            const email = vendorEmail(v.name, v.category, current.orgName);
            const sent = !!v.email_marked_sent_at;
            return (
              <li key={v.id} className="rounded-xl border p-5">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="font-medium">{v.name}</h2>
                  <span className="text-sm text-muted-foreground">{v.category ? categoryLabels[v.category] ?? v.category : "Software"}</span>
                  {sent && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-900">Sent</span>}
                  <div className="ml-auto flex gap-2">
                    <CopyButton text={`Subject: ${email.subject}\n\n${email.body}`} />
                    <form action={setVendorSent}>
                      <input type="hidden" name="id" value={v.id} />
                      <input type="hidden" name="sent" value={sent ? "false" : "true"} />
                      <button className="h-7 rounded-lg border px-2.5 text-[0.8rem] hover:bg-muted">{sent ? "Mark as not sent" : "Mark as sent"}</button>
                    </form>
                  </div>
                </div>
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm text-muted-foreground">Show email</summary>
                  <p className="mt-2 text-sm font-medium">Subject: {email.subject}</p>
                  <pre className="mt-2 rounded-lg bg-muted p-3 text-sm whitespace-pre-wrap">{email.body}</pre>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
