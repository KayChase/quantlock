import Link from "next/link";
import { PageLoading } from "@/components/states/page-loading";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { removeDomain, setMonitoringInterval } from "@/app/admin/actions";
import { AutoRefresh } from "@/components/admin/auto-refresh";
import { AddDomainsForm, ConsultantVerifyForm, InviteForm, JobButton, PendingDomainsForm } from "@/components/admin/forms";
import { NewDraftButton } from "@/components/admin/report-forms";
import { RoadmapList, type RoadmapRow } from "@/components/assessment/roadmap-list";
import { ScoreCard } from "@/components/assessment/score-card";
import { PostureChip, toPosture } from "@/components/assets/posture-chip";
import { assessAndSnapshot } from "@/lib/assessment/load";
import { type AlertRow, alertSentence } from "@/lib/monitoring/messages";
import { createClient } from "@/lib/supabase/server";
import { ok, allOk } from "@/lib/supabase/ok";

const dateFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "long", timeZone: "UTC" });
const fmt = (d: string | null | undefined) => (d ? dateFmt.format(new Date(d)) : "—");

export default function OrgPage({ params }: PageProps<"/admin/orgs/[id]">) {
  return (
    <Suspense fallback={<PageLoading label="Loading…" />}>
      {params.then(({ id }) => <Org id={id} />)}
    </Suspense>
  );
}

async function Org({ id }: { id: string }) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = await createClient();
  const [org, members, domains, attestation, unattested, jobs, results, targets] = await allOk([
    db.from("organizations").select("id, name, sector").eq("id", id).maybeSingle(),
    db.from("org_members").select("user_id, role, created_at").eq("org_id", id),
    db.from("domains").select("id, hostname, source, approval, resolves, parent_domain_id, discovered_at, verified_at, verification_method").eq("org_id", id).order("hostname"),
    db.from("attestations").select("attested_at, ip, user_id, domains_snapshot").eq("org_id", id).order("attested_at", { ascending: false }).limit(1).maybeSingle(),
    db.rpc("unattested_domains", { target_org: id }),
    db.from("scan_jobs").select("id, kind, status, created_at, finished_at, error, summary").eq("org_id", id).order("created_at", { ascending: false }).limit(8),
    db.from("latest_target_results").select("target_id, result_id, hostname, port, protocol, posture, status, checked_at").eq("org_id", id),
    db.from("targets").select("id, hostname, port, protocol, role, provider").eq("org_id", id).order("protocol").order("hostname"),
  ]);
  if (!org) notFound();
  const assessment = await assessAndSnapshot(org.id);
  const [orgRow, alertRows] = await allOk([
    db.from("organizations").select("monitoring_interval_days, last_monitoring_scan_at").eq("id", org.id).maybeSingle(),
    db.from("alerts").select("id, kind, severity, payload, created_at, emailed_at, read_at").eq("org_id", org.id).order("created_at", { ascending: false }).limit(15),
  ]);
  const reports = ok(await db.from("reports").select("id, title, status, created_at, published_at, sent_at").eq("org_id", org.id).order("created_at", { ascending: false }));
  const roadmap = ok(await db.from("roadmap_items")
    .select("id, title, why, owner, effort, priority, technical_detail, status, active, resolved_at")
    .eq("org_id", org.id).eq("active", true).order("sort_order"));

  // members/attestations reference auth.users, so fetch their emails separately.
  const peopleIds = [...new Set([...(members ?? []).map((m) => m.user_id), ...(attestation ? [attestation.user_id] : [])])];
  const people = peopleIds.length
    ? ok(await db.from("profiles").select("id, email").in("id", peopleIds))
    : [];
  const emailOf = new Map((people ?? []).map((p) => [p.id, p.email]));

  const hostById = new Map((domains ?? []).map((d) => [d.id, d.hostname]));
  const approved = (domains ?? []).filter((d) => d.approval === "approved");
  const pending = (domains ?? []).filter((d) => d.approval === "pending");
  const rejected = (domains ?? []).filter((d) => d.approval === "rejected");
  const resultByTarget = new Map((results ?? []).map((r) => [r.target_id, r]));
  const active = (jobs ?? []).some((j) => j.status === "queued" || j.status === "running");
  const missing = unattested ?? [];

  return (
    <div className="space-y-12">
      <AutoRefresh active={active} />
      <header>
        <Link href="/admin" className="text-sm text-muted-foreground hover:underline">← Clients</Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{org.name}</h1>
        {org.sector && <p className="text-sm text-muted-foreground">{org.sector.replace("_", " ")}</p>}
      </header>

      {assessment && (
        <Section title="Assessment" intro="Recomputed whenever scan results or questionnaire answers change. Each change is kept as a history point.">
          <ScoreCard score={assessment.score} />
          <p className="mt-3 text-sm text-muted-foreground">
            Questionnaire: {Object.values(assessment.input.answers).filter((a) => a && !a.unknown).length} answered,{" "}
            {Object.values(assessment.input.answers).filter((a) => a?.unknown).length} &quot;I don&apos;t know&quot;.
          </p>
          {roadmap && roadmap.length > 0 && (
            <div className="mt-6">
              <h3 className="mb-3 font-medium">Roadmap (client sees and updates status)</h3>
              <RoadmapList items={roadmap as RoadmapRow[]} editable={false} />
            </div>
          )}
        </Section>
      )}

      <Section title="Monitoring" intro="Free for every client. It turns on once the client verifies a domain, and scheduled rescans only cover verified domains (and their subdomains).">
        <p className="text-sm">
          Monitoring: <strong>{domains?.some((d) => d.verified_at) ? "on" : "off (no verified domain yet)"}</strong>
          {" · "}last scheduled scan: {fmt(orgRow?.last_monitoring_scan_at)}
        </p>
        <form action={setMonitoringInterval} className="mt-3 flex items-center gap-2 text-sm">
          <input type="hidden" name="orgId" value={org.id} />
          <label htmlFor="days">Rescan every</label>
          <input id="days" name="days" type="number" min={1} max={90} defaultValue={orgRow?.monitoring_interval_days ?? 7} className="h-8 w-16 rounded-lg border px-2" />
          <span>days</span>
          <button className="h-8 rounded-lg border px-3 hover:bg-muted">Save</button>
        </form>
        <h3 className="mt-5 mb-2 text-sm font-medium">Verified domains</h3>
        <ul className="space-y-2 text-sm">
          {approved.filter((d) => !d.parent_domain_id).map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3">
              <span className="font-mono">{d.hostname}</span>
              {d.verified_at
                ? <span className="text-emerald-400">verified{d.verification_method ? ` (${d.verification_method.replace("_", " ")})` : ""}</span>
                : <><span className="text-muted-foreground">not verified</span><ConsultantVerifyForm orgId={org.id} domainId={d.id} /></>}
            </li>
          ))}
        </ul>
        {alertRows && alertRows.length > 0 && (
          <>
            <h3 className="mt-5 mb-2 text-sm font-medium">Recent alerts</h3>
            <ul className="space-y-1 text-sm">
              {alertRows.map((a) => (
                <li key={a.id}>
                  <span className="text-muted-foreground">{fmt(a.created_at)}</span> · {alertSentence(a as AlertRow)}
                  <span className="text-muted-foreground">{a.emailed_at ? " · emailed" : " · not emailed yet"}{a.read_at ? " · read" : ""}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>

      <Section title="Reports" intro="A draft freezes the current results, score and roadmap. Edit the summary, publish to generate the PDF, then send it.">
        <NewDraftButton orgId={org.id} />
        {reports && reports.length > 0 && (
          <ul className="mt-4 divide-y rounded-lg border text-sm">
            {reports.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
                <Link href={`/admin/reports/${r.id}`} className="font-medium underline-offset-2 hover:underline">{r.title}</Link>
                <span className={r.status === "published" ? "text-emerald-400" : "text-muted-foreground"}>{r.status}</span>
                <span className="text-muted-foreground">{fmt(r.published_at ?? r.created_at)}</span>
                {r.sent_at && <span className="text-muted-foreground">sent {fmt(r.sent_at)}</span>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="People" intro="Owners can authorize scans; viewers can only see results.">
        <ul className="mb-4 divide-y rounded-lg border text-sm">
          {members?.length ? members.map((m) => (
            <li key={m.user_id} className="flex justify-between px-3 py-2">
              <span>{emailOf.get(m.user_id) ?? m.user_id}</span>
              <span className="text-muted-foreground">{m.role === "client_owner" ? "Owner" : "Viewer"}</span>
            </li>
          )) : <li className="px-3 py-2 text-muted-foreground">No one invited yet.</li>}
        </ul>
        <InviteForm orgId={org.id} />
      </Section>

      <Section title="Authorization" intro="A client owner must confirm they're authorized to request the assessment before a full scan runs.">
        {attestation ? (
          <p className="text-sm">
            Last confirmed by <strong>{emailOf.get(attestation.user_id) ?? "a client owner"}</strong> on {fmt(attestation.attested_at)}
            {attestation.ip ? ` from ${String(attestation.ip)}` : ""}, covering {attestation.domains_snapshot.length} domain(s).
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">Not yet confirmed.</p>
        )}
        {missing.length > 0 && (
          <p className="mt-2 text-sm font-medium text-amber-400">
            Not yet covered: {missing.slice(0, 8).join(", ")}{missing.length > 8 ? ` and ${missing.length - 8} more` : ""}.
            The client needs to confirm again in their portal.
          </p>
        )}
      </Section>

      <Section title={`Domains (${approved.length} approved)`}>
        <AddDomainsForm orgId={org.id} />
        {approved.length > 0 && (
          <table className="mt-6 w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1 font-medium">Domain</th><th className="font-medium">Source</th><th className="font-medium">DNS</th><th /></tr></thead>
            <tbody className="divide-y">
              {approved.map((d) => (
                <tr key={d.id}>
                  <td className="py-1.5 font-mono">{d.hostname}</td>
                  <td className="text-muted-foreground">{d.source === "ct_discovered" ? "Discovered" : "Added"}</td>
                  <td className="text-muted-foreground">{d.resolves === null ? "—" : d.resolves ? "Resolves" : "Doesn't resolve"}</td>
                  <td className="text-right">
                    <form action={removeDomain}>
                      <input type="hidden" name="orgId" value={org.id} /><input type="hidden" name="id" value={d.id} />
                      <button className="text-xs text-muted-foreground hover:text-destructive">Remove</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title="Subdomain discovery" intro="Searches public certificate logs for subdomains of approved root domains. Nothing found here is scanned until you approve it.">
        <JobButton orgId={org.id} kind="discovery" label="Find subdomains" disabled={approved.length === 0} />
        {pending.length > 0 ? (
          <div className="mt-4">
            <h3 className="mb-2 text-sm font-medium">{pending.length} waiting for approval</h3>
            <PendingDomainsForm orgId={org.id} domains={pending.map((d) => ({ id: d.id, hostname: d.hostname, parent: d.parent_domain_id ? hostById.get(d.parent_domain_id) ?? null : null }))} />
          </div>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">No subdomains waiting for approval.</p>
        )}
        {rejected.length > 0 && <p className="mt-3 text-xs text-muted-foreground">{rejected.length} rejected (kept so they aren&apos;t suggested again).</p>}
      </Section>

      <Section title="Scans" intro="Scans every approved domain on HTTPS and each root domain's mail servers on SMTP (port 25).">
        <JobButton orgId={org.id} kind="full" label="Run full scan" disabled={approved.length === 0 || missing.length > 0} />
        {missing.length > 0 && approved.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Disabled until the client confirms authorization.</p>}
        {jobs && jobs.length > 0 && (
          <ul className="mt-4 divide-y rounded-lg border text-sm">
            {jobs.map((j) => (
              <li key={j.id} className="flex flex-wrap gap-x-4 gap-y-1 px-3 py-2">
                <span className="font-medium">{j.kind === "org_full" ? "Full scan" : j.kind === "discovery" ? "Discovery" : j.kind}</span>
                <span className={j.status === "failed" ? "text-destructive" : "text-muted-foreground"}>{j.status}</span>
                <span className="text-muted-foreground">{fmt(j.created_at)}</span>
                {j.error && <span className="w-full text-destructive">{j.error}</span>}
                {j.summary && <span className="w-full font-mono text-xs text-muted-foreground break-all">{JSON.stringify(j.summary)}</span>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={`Results (${targets?.length ?? 0} targets)`}>
        {targets?.length ? (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-muted-foreground"><tr><th className="px-3 py-2 font-medium">Target</th><th className="px-3 py-2 font-medium">Type</th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2 font-medium">Checked</th><th /></tr></thead>
              <tbody className="divide-y">
                {targets.map((t) => {
                  const r = resultByTarget.get(t.id);
                  return (
                    <tr key={t.id}>
                      <td className="px-3 py-2 font-mono">{t.hostname}:{t.port}</td>
                      <td className="px-3 py-2 text-muted-foreground">{t.protocol === "smtp" ? `Mail${t.provider ? ` (${t.provider})` : ""}` : "Website"}</td>
                      <td className="px-3 py-2"><PostureChip posture={toPosture(r?.posture)} /></td>
                      <td className="px-3 py-2 text-muted-foreground">{fmt(r?.checked_at)}</td>
                      <td className="px-3 py-2 text-right">{r && <Link href={`/admin/results/${r.result_id}`} className="text-xs underline">Evidence</Link>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="text-sm text-muted-foreground">No targets yet. Run a full scan to create them.</p>}
      </Section>
    </div>
  );
}

function Section({ title, intro, children }: { title: string; intro?: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-semibold">{title}</h2>
      {intro && <p className="mb-4 text-sm text-muted-foreground">{intro}</p>}
      {!intro && <div className="mb-3" />}
      {children}
    </section>
  );
}
