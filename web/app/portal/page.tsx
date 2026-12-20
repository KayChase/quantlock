import Link from "next/link";
import { PageLoading } from "@/components/states/page-loading";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { type Posture, PostureChip, postureMeta, toPosture } from "@/components/assets/posture-chip";
import { markAlertsRead } from "@/app/portal/alert-actions";
import { ScoreCard } from "@/components/assessment/score-card";
import { ScoreTrend } from "@/components/assessment/score-trend";
import { type AlertRow, alertSentence } from "@/lib/monitoring/messages";
import { AttestForm } from "@/components/portal/attest-form";
import { assessAndSnapshot } from "@/lib/assessment/load";
import { priorityLabels } from "@/lib/assessment/roadmap";
import { attestationStatement } from "@/lib/attestation";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { ok, allOk } from "@/lib/supabase/ok";

const dateFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

export default function PortalPage({ searchParams }: PageProps<"/portal">) {
  return (
    <Suspense fallback={<PageLoading label="Loading…" />}>
      {searchParams.then((sp) => (
        <Dashboard orgParam={typeof sp.org === "string" ? sp.org : undefined} filter={typeof sp.status === "string" ? sp.status : undefined} />
      ))}
    </Suspense>
  );
}

async function Dashboard({ orgParam, filter }: { orgParam?: string; filter?: string }) {
  const user = await requireUser();
  const db = await createClient();
  // RLS: this only ever returns the signed-in user's own memberships.
  const memberships = ok(await db
    .from("org_members").select("org_id, role, organizations(id, name)").eq("user_id", user.id));
  if (!memberships?.length) {
    if (user.isAdmin) redirect("/admin");
    return <p className="text-muted-foreground">Your account isn&apos;t linked to an organization yet. Contact your consultant.</p>;
  }
  const current = memberships.find((m) => m.org_id === orgParam) ?? memberships[0];
  const org = current.organizations!;
  const isOwner = current.role === "client_owner";

  const assessment = await assessAndSnapshot(org.id);
  const [alerts, history] = await allOk([
    db.from("alerts").select("id, kind, severity, payload, created_at").eq("org_id", org.id).is("read_at", null).order("created_at", { ascending: false }).limit(10),
    db.from("scores").select("score, computed_at").eq("org_id", org.id).not("score", "is", null).order("computed_at").limit(200),
  ]);
  const [topActions, answeredRows] = await allOk([
    db.from("roadmap_items").select("id, title, priority").eq("org_id", org.id).eq("active", true).neq("status", "done").order("sort_order").limit(3),
    db.from("questionnaire_answers").select("question_key").eq("org_id", org.id),
  ]);
  const [domains, targets, results, unattested, lastAttest] = await allOk([
    db.from("domains").select("id, hostname").eq("org_id", org.id).eq("approval", "approved").order("hostname"),
    db.from("targets").select("id, hostname, port, protocol, provider, domain_id").eq("org_id", org.id).eq("enabled", true),
    db.from("latest_target_results").select("target_id, posture, checked_at").eq("org_id", org.id),
    db.rpc("unattested_domains", { target_org: org.id }),
    db.from("attestations").select("attested_at").eq("org_id", org.id).order("attested_at", { ascending: false }).limit(1).maybeSingle(),
  ]);

  const resultByTarget = new Map((results ?? []).map((r) => [r.target_id, r]));
  const covered = new Set((targets ?? []).filter((t) => t.protocol === "https").map((t) => t.hostname));
  type Row = { key: string; name: string; kind: string; posture: Posture; checked: string | null };
  const rows: Row[] = [
    ...(targets ?? []).map((t) => {
      const r = resultByTarget.get(t.id);
      return {
        key: t.id,
        name: t.protocol === "https" ? t.hostname : `${t.hostname}`,
        kind: t.protocol === "smtp" ? `Email server${t.provider ? ` (${t.provider})` : ""}` : "Website",
        posture: toPosture(r?.posture),
        checked: r?.checked_at ?? null,
      };
    }),
    // Approved but not yet scanned: shown honestly as "Not checked".
    ...(domains ?? []).filter((d) => !covered.has(d.hostname)).map((d) => ({
      key: d.id, name: d.hostname, kind: "Website", posture: "not_checked" as Posture, checked: null,
    })),
  ].sort((a, b) => a.name.localeCompare(b.name));
  const counts = rows.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.posture]: (acc[r.posture] ?? 0) + 1 }), {});
  const shown = filter && filter in postureMeta ? rows.filter((r) => r.posture === filter) : rows;
  const needsAttestation = (unattested?.length ?? 0) > 0;

  return (
    <div className="space-y-10">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{org.name}</h1>
        {memberships.length > 1 && (
          <nav className="mt-2 flex gap-3 text-sm">
            {memberships.map((m) => (
              <Link key={m.org_id} href={`/portal?org=${m.org_id}`} className={m.org_id === org.id ? "font-medium" : "text-muted-foreground underline"}>
                {m.organizations?.name}
              </Link>
            ))}
          </nav>
        )}
      </header>

      {assessment && <ScoreCard score={assessment.score} compact />}

      {(history?.length ?? 0) > 1 && (
        <section aria-labelledby="trend-heading">
          <h2 id="trend-heading" className="text-lg font-semibold">Readiness score over time</h2>
          <ScoreTrend points={history!.map((h) => ({ at: h.computed_at, score: Number(h.score) }))} />
        </section>
      )}

      {(alerts?.length ?? 0) > 0 && (
        <section aria-labelledby="alerts-heading" className="rounded-xl border p-5">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="alerts-heading" className="text-lg font-semibold">What changed</h2>
            <form action={markAlertsRead}>
              {alerts!.map((a) => <input key={a.id} type="hidden" name="id" value={a.id} />)}
              <button className="text-sm underline">Mark all as read</button>
            </form>
          </div>
          <ul className="mt-3 space-y-2">
            {alerts!.map((a) => (
              <li key={a.id} className="flex gap-3 text-sm">
                <span className={a.severity === "good" ? "text-emerald-400" : a.severity === "critical" ? "text-red-400" : "text-amber-400"} aria-hidden>●</span>
                <span className="flex-1">{alertSentence(a as AlertRow)}</span>
                <span className="text-muted-foreground">{dateFmt.format(new Date(a.created_at))}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(topActions?.length ?? 0) > 0 && (
        <section aria-labelledby="top-heading">
          <div className="flex items-baseline justify-between">
            <h2 id="top-heading" className="text-lg font-semibold">Do these first</h2>
            <Link href="/portal/roadmap" className="text-sm underline">Full roadmap</Link>
          </div>
          <ol className="mt-3 space-y-2">
            {topActions!.map((a, i) => (
              <li key={a.id} className="flex gap-3 rounded-lg border p-3">
                <span className="text-muted-foreground tabular-nums">{i + 1}.</span>
                <span className="flex-1">{a.title}</span>
                <span className="text-xs text-muted-foreground">{priorityLabels[a.priority]}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {(answeredRows?.length ?? 0) === 0 && (
        <section className="rounded-xl border bg-muted/40 p-5">
          <h2 className="font-semibold">Tell us what scanning can&apos;t see</h2>
          <p className="mt-1 text-sm text-muted-foreground">A 10-minute questionnaire about your data, vendors and remote access. Until it&apos;s done, unanswered questions count against your score.</p>
          <Link href="/portal/questionnaire" className="mt-3 inline-block text-sm font-medium underline">Start the questionnaire</Link>
        </section>
      )}

      {needsAttestation && (
        <section className="rounded-xl border border-amber-700 bg-amber-950/60 p-6">
          <h2 className="font-semibold">Before we can check your systems</h2>
          <p className="mt-1 mb-4 text-sm text-muted-foreground">
            We only do what a normal browser or mail server does, but we still need someone authorized to approve it. These are the {domains?.length ?? 0} domains we&apos;d check:
          </p>
          <ul className="mb-4 max-h-40 overflow-auto rounded-lg border bg-background p-3 font-mono text-sm">
            {(domains ?? []).map((d) => <li key={d.id}>{d.hostname}</li>)}
          </ul>
          {isOwner ? (
            <AttestForm orgId={org.id} statement={attestationStatement(org.name)} />
          ) : (
            <p className="text-sm">An owner of your organization needs to confirm this. You have view-only access.</p>
          )}
        </section>
      )}
      {!needsAttestation && lastAttest && (
        <p className="text-sm text-muted-foreground">Assessment authorized on {dateFmt.format(new Date(lastAttest.attested_at))}.</p>
      )}

      <section>
        <h2 className="text-lg font-semibold">Your websites and email servers</h2>
        <div className="mt-3 mb-4 flex flex-wrap gap-2 text-sm" role="group" aria-label="Filter by status">
          <FilterLink label={`All (${rows.length})`} href="/portal" active={!filter} org={memberships.length > 1 ? org.id : undefined} />
          {(Object.keys(postureMeta) as Posture[]).map((p) => counts[p] ? (
            <FilterLink key={p} label={`${postureMeta[p].label} (${counts[p]})`} href={`/portal?status=${p}`} active={filter === p} org={memberships.length > 1 ? org.id : undefined} />
          ) : null)}
        </div>
        {shown.length ? (
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-muted-foreground">
                <tr><th className="px-4 py-2 font-medium">Name</th><th className="px-4 py-2 font-medium">Type</th><th className="px-4 py-2 font-medium">Status</th><th className="px-4 py-2 font-medium">Last checked</th></tr>
              </thead>
              <tbody className="divide-y">
                {shown.map((r) => (
                  <tr key={r.key}>
                    <td className="px-4 py-2 font-mono break-all">{r.name}</td>
                    <td className="px-4 py-2 text-muted-foreground">{r.kind}</td>
                    <td className="px-4 py-2"><PostureChip posture={r.posture} /></td>
                    <td className="px-4 py-2 text-muted-foreground">{r.checked ? dateFmt.format(new Date(r.checked)) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing here yet. Your consultant is setting things up.</p>
        )}
        <dl className="mt-4 grid gap-x-6 gap-y-1 text-xs text-muted-foreground sm:grid-cols-2">
          {(Object.keys(postureMeta) as Posture[]).map((p) => (
            <div key={p} className="flex gap-2"><dt className="font-medium">{postureMeta[p].label}:</dt><dd>{postureMeta[p].help}</dd></div>
          ))}
        </dl>
      </section>
    </div>
  );
}

function FilterLink({ label, href, active, org }: { label: string; href: string; active: boolean; org?: string }) {
  const url = org ? `${href}${href.includes("?") ? "&" : "?"}org=${org}` : href;
  return (
    <Link href={url} aria-current={active ? "true" : undefined}
      className={cn("rounded-full border px-3 py-1", active ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>
      {label}
    </Link>
  );
}
