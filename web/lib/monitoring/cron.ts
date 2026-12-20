import "server-only";
import { assessAndSnapshot } from "@/lib/assessment/load";
import { sendEmail } from "@/lib/email";
import { type AlertRow, alertEmail, digestDue, digestEmail } from "@/lib/monitoring/messages";
import { createAdminClient } from "@/lib/supabase/admin";
import { allOk, ok } from "@/lib/supabase/ok";
import { publicSiteUrl } from "@/lib/urls";

// System jobs, run by the cron endpoint with the service role. Every step is idempotent:
// running it twice sends nothing twice.

const portal = () => publicSiteUrl("/portal");

type Recipient = { userId: string; email: string; alertsImmediate: boolean; digest: string; lastDigestAt: string | null; memberSince: string };

async function recipients(orgId: string): Promise<Recipient[]> {
  const db = createAdminClient();
  const [members, prefs] = await allOk([
    db.from("org_members").select("user_id, created_at").eq("org_id", orgId),
    db.from("notification_prefs").select("user_id, alerts_immediate, digest, last_digest_at").eq("org_id", orgId),
  ]);
  if (!members?.length) return [];
  const profiles = ok(await db.from("profiles").select("id, email").in("id", members.map((m) => m.user_id)));
  return members.flatMap((m) => {
    const email = profiles?.find((p) => p.id === m.user_id)?.email;
    if (!email) return [];
    const p = prefs?.find((x) => x.user_id === m.user_id);
    return [{ userId: m.user_id, email, alertsImmediate: p?.alerts_immediate ?? true, digest: p?.digest ?? "weekly", lastDigestAt: p?.last_digest_at ?? null, memberSince: m.created_at }];
  });
}

/** Monitoring is free: every org with at least one verified domain (same rule as
 *  the database's monitoring_active and the worker's scheduler). */
async function monitoredOrgs(): Promise<{ id: string; name: string }[]> {
  const db = createAdminClient();
  const data = ok(await db.from("organizations").select("id, name, domains!inner(id)").not("domains.verified_at", "is", null));
  return (data ?? []).map((o) => ({ id: o.id, name: o.name }));
}

export async function sendPendingAlerts(): Promise<{ orgs: number; emails: number }> {
  const db = createAdminClient();
  const cutoff = new Date(Date.now() - 7 * 86_400_000).toISOString();
  let emails = 0;
  const orgs = await monitoredOrgs();
  for (const org of orgs) {
    // Wait for a running scan to finish so the client gets ONE complete email per scan,
    // not a partial one mid-scan followed by another.
    const { count: running, error: runErr } = await db.from("scan_jobs").select("id", { count: "exact", head: true })
      .eq("org_id", org.id).in("kind", ["org_full", "org_rescan"]).in("status", ["queued", "running"]);
    if (runErr) throw runErr;
    if (running) continue;
    const alerts = ok(await db.from("alerts").select("id, kind, severity, payload, created_at")
      .eq("org_id", org.id).is("emailed_at", null).gte("created_at", cutoff).order("created_at"));
    if (!alerts?.length) continue;
    const to = (await recipients(org.id)).filter((r) => r.alertsImmediate).map((r) => r.email);
    if (to.length) {
      const m = alertEmail(org.name, alerts as AlertRow[], portal());
      const res = await sendEmail({ to, ...m });
      if (!res.ok) { console.error("alert email failed", org.id, res.error); continue; }
      emails++;
    }
    // Mark as handled even if nobody wants immediate emails: they'll be in the digest.
    ok(await db.from("alerts").update({ emailed_at: new Date().toISOString() }).in("id", alerts.map((a) => a.id)));
  }
  return { orgs: orgs.length, emails };
}

export async function sendDigests(now = new Date()): Promise<{ sent: number }> {
  const db = createAdminClient();
  let sent = 0;
  for (const org of await monitoredOrgs()) {
    const due = (await recipients(org.id)).filter((r) => digestDue({ digest: r.digest, last_digest_at: r.lastDigestAt }, now, r.memberSince));
    if (!due.length) continue;
    for (const period of ["weekly", "monthly"] as const) {
      const group = due.filter((r) => r.digest === period);
      if (!group.length) continue;
      const since = new Date(now.getTime() - (period === "monthly" ? 30 : 7) * 86_400_000).toISOString();
      const [scores, alerts, open, done] = await allOk([
        db.from("scores").select("score, computed_at").eq("org_id", org.id).order("computed_at", { ascending: false }).limit(50),
        db.from("alerts").select("id, kind, severity, payload, created_at").eq("org_id", org.id).gte("created_at", since).order("created_at"),
        db.from("roadmap_items").select("title, status").eq("org_id", org.id).eq("active", true).neq("status", "done").order("sort_order"),
        db.from("roadmap_items").select("id").eq("org_id", org.id).gte("resolved_at", since),
      ]);
      const now_ = scores?.[0]?.score ?? null;
      const before = scores?.find((s) => s.computed_at < since)?.score ?? null;
      const m = digestEmail({
        orgName: org.name, period, scoreNow: now_ === null ? null : Number(now_), scoreBefore: before === null ? null : Number(before),
        alerts: (alerts ?? []) as AlertRow[], openActions: open?.length ?? 0, doneSince: done?.length ?? 0, topAction: open?.[0]?.title ?? null,
      }, portal());
      const res = await sendEmail({ to: group.map((r) => r.email), ...m });
      if (!res.ok) { console.error("digest failed", org.id, res.error); continue; }
      sent++;
      ok(await db.from("notification_prefs").upsert(
        group.map((r) => ({ user_id: r.userId, org_id: org.id, digest: r.digest, alerts_immediate: r.alertsImmediate, last_digest_at: now.toISOString() })),
        { onConflict: "user_id,org_id" },
      ));
    }
  }
  return { sent };
}

/** Record score history after scheduled rescans, so the trend chart has points. */
export async function snapshotMonitoredScores(): Promise<number> {
  let n = 0;
  for (const org of await monitoredOrgs()) {
    if (await assessAndSnapshot(org.id, { system: true })) n++;
  }
  return n;
}

export async function purgeExpired(): Promise<number> {
  const data = ok(await createAdminClient().rpc("purge_expired_free_checks"));
  return data ?? 0;
}
