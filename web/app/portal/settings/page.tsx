import type { Metadata } from "next";
import { PageLoading } from "@/components/states/page-loading";
import { Suspense } from "react";
import { PrefsForm, VerifyDomain } from "@/components/portal/settings-forms";
import { currentOrg } from "@/lib/portal";
import { createClient } from "@/lib/supabase/server";
import { allOk } from "@/lib/supabase/ok";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage({ searchParams }: PageProps<"/portal/settings">) {
  return (
    <Suspense fallback={<PageLoading label="Loading…" />}>
      {searchParams.then((sp) => <Content orgParam={typeof sp.org === "string" ? sp.org : undefined} />)}
    </Suspense>
  );
}

async function Content({ orgParam }: { orgParam?: string }) {
  const { user, current } = await currentOrg(orgParam);
  if (!current) return <p className="text-muted-foreground">Your account isn&apos;t linked to an organization yet.</p>;
  const db = await createClient();
  const [pref, domains, members] = await allOk([
    db.from("notification_prefs").select("alerts_immediate, digest").eq("org_id", current.orgId).eq("user_id", user.id).maybeSingle(),
    db.from("domains").select("id, hostname, verification_token, verified_at, verification_method, verification_error").eq("org_id", current.orgId).eq("approval", "approved").is("parent_domain_id", null).order("hostname"),
    db.from("org_members").select("user_id, role").eq("org_id", current.orgId),
  ]);
  const isOwner = current.role === "client_owner";
  return (
    <div className="space-y-10">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Email notifications</h2>
        <PrefsForm orgId={current.orgId} alerts={pref?.alerts_immediate ?? true} digest={pref?.digest ?? "weekly"} />
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Domain verification</h2>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Monitoring is free and starts as soon as you verify a domain. It only checks domains you&apos;ve shown you control, and verifying a domain also covers its subdomains.
          {!isOwner && " An owner of your organization needs to do this."}
        </p>
        {domains?.length ? (
          <ul className="space-y-3">
            {domains.map((d) => (
              <VerifyDomain key={d.id} id={d.id} hostname={d.hostname} token={d.verification_token} verifiedAt={d.verified_at}
                method={d.verification_method} lastError={d.verification_error} canEdit={isOwner} />
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">No domains yet.</p>}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Your team</h2>
        <p className="text-sm text-muted-foreground">{members?.length ?? 0} people have access. To add or remove someone, ask your consultant.</p>
      </section>
    </div>
  );
}
