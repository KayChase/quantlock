"use server";

import { randomBytes } from "node:crypto";
import { refresh } from "next/cache";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { hit } from "@/lib/rate-limit";
import { scannerEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type SettingsState = { error?: string; message?: string };

export async function savePrefs(_prev: SettingsState, form: FormData): Promise<SettingsState> {
  const user = await requireUser();
  const parsed = z.object({ orgId: z.string().uuid(), digest: z.enum(["weekly", "monthly", "off"]) })
    .safeParse({ orgId: form.get("orgId"), digest: form.get("digest") });
  if (!parsed.success) return { error: "Check your choices." };
  const { error } = await (await createClient()).from("notification_prefs").upsert({
    user_id: user.id, org_id: parsed.data.orgId, digest: parsed.data.digest,
    alerts_immediate: form.get("alerts") === "on", updated_at: new Date().toISOString(),
  }, { onConflict: "user_id,org_id" });
  if (error) return { error: "Couldn't save your preferences." };
  refresh();
  return { message: "Saved." };
}

/** Load a domain the caller may see (RLS), and check they're an owner of its org. */
async function ownedDomain(domainId: unknown) {
  const user = await requireUser();
  const id = z.string().uuid().safeParse(domainId);
  if (!id.success) return null;
  const db = await createClient();
  const { data: d } = await db.from("domains").select("id, org_id, hostname, verification_token, verified_at").eq("id", id.data).maybeSingle();
  if (!d) return null;
  const { data: m } = await db.from("org_members").select("role").eq("org_id", d.org_id).eq("user_id", user.id).maybeSingle();
  if (m?.role !== "client_owner" && !user.isAdmin) return null;
  return { user, d };
}

export async function startVerification(_prev: SettingsState, form: FormData): Promise<SettingsState> {
  const r = await ownedDomain(form.get("domainId"));
  if (!r) return { error: "Only an owner of your organization can verify domains." };
  if (r.d.verification_token) return {};
  // Token written with the service role: clients can read domains but not edit them.
  await createAdminClient().from("domains").update({ verification_token: randomBytes(16).toString("hex") })
    .eq("id", r.d.id).is("verification_token", null);
  refresh();
  return {};
}

export async function checkVerification(_prev: SettingsState, form: FormData): Promise<SettingsState> {
  const r = await ownedDomain(form.get("domainId"));
  if (!r) return { error: "Only an owner of your organization can verify domains." };
  if (!r.d.verification_token) return { error: "Start verification first." };
  if (!(await hit(`verify:${r.d.id}`, 3600, 12))) return { error: "Too many checks for this domain. Try again in an hour." };

  // The scanner does the DNS and HTTPS lookups: it has the SSRF guard; this app doesn't.
  const env = scannerEnv();
  let result: { verified: boolean; method: string | null; detail: string };
  try {
    const res = await fetch(`${env.SCANNER_URL}/verify-domain`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.SCANNER_API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ hostname: r.d.hostname, token: r.d.verification_token }),
      signal: AbortSignal.timeout(30_000), cache: "no-store",
    });
    if (!res.ok) throw new Error(`scanner ${res.status}`);
    result = await res.json();
  } catch {
    return { error: "We couldn't run the check right now. Please try again in a few minutes." };
  }
  const now = new Date().toISOString();
  await createAdminClient().from("domains").update(result.verified
    ? { verified_at: now, verification_method: result.method as "dns_txt" | "well_known", verification_checked_at: now, verification_error: null }
    : { verification_checked_at: now, verification_error: result.detail.slice(0, 500) }).eq("id", r.d.id);
  await audit(r.user.id, result.verified ? "domain.verified" : "domain.verify_failed", { orgId: r.d.org_id, type: "domain", id: r.d.id }, { hostname: r.d.hostname, method: result.method });
  refresh();
  return result.verified ? { message: `${r.d.hostname} is verified.` } : { error: result.detail };
}
