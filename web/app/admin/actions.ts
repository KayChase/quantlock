"use server";

// Admin mutations. Every action re-checks the caller is a platform admin, runs as
// that user (so RLS applies too), and writes the audit log. The service role is
// used only where Supabase requires it (sending invitations).

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth";
import { parseDomainList } from "@/lib/domains";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type ActionState = { error?: string; message?: string };

const uuid = z.string().uuid();
const sectors = ["school", "local_government", "healthcare", "legal", "financial", "other"] as const;

export async function createOrg(_prev: ActionState, form: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const parsed = z
    .object({ name: z.string().trim().min(1).max(200), sector: z.enum(sectors) })
    .safeParse({ name: form.get("name"), sector: form.get("sector") });
  if (!parsed.success) return { error: "Enter a name and choose a sector." };

  const { data, error } = await (await createClient())
    .from("organizations")
    .insert(parsed.data)
    .select("id")
    .single();
  if (error || !data) return { error: "Couldn't create the organization." };
  await audit(admin.id, "org.create", { orgId: data.id, type: "organization", id: data.id }, parsed.data);
  redirect(`/admin/orgs/${data.id}`);
}

export async function addDomains(_prev: ActionState, form: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const orgId = uuid.safeParse(form.get("orgId"));
  if (!orgId.success) return { error: "Unknown organization." };

  let text = String(form.get("domains") ?? "");
  const file = form.get("file");
  if (file instanceof File && file.size > 0) {
    if (file.size > 1_000_000) return { error: "That file is too large (1 MB max)." };
    text += "\n" + (await file.text());
  }
  const parsed = parseDomainList(text);
  if (parsed.valid.length === 0) {
    return { error: parsed.invalid.length ? `No valid domains found. Not recognized: ${parsed.invalid.slice(0, 5).join(", ")}` : "Paste or upload at least one domain." };
  }

  // Domains the consultant enters are the client's own list, so they start approved.
  const now = new Date().toISOString();
  const { data, error } = await (await createClient())
    .from("domains")
    .upsert(
      parsed.valid.map((hostname) => ({
        org_id: orgId.data, hostname, source: "manual" as const, approval: "approved" as const,
        approved_by: admin.id, approved_at: now,
      })),
      { onConflict: "org_id,hostname", ignoreDuplicates: true },
    )
    .select("hostname");
  if (error) return { error: "Couldn't save the domains." };

  const added = data?.length ?? 0;
  await audit(admin.id, "domains.add", { orgId: orgId.data, type: "organization", id: orgId.data }, {
    added: data?.map((d) => d.hostname) ?? [],
  });
  refresh();
  const parts = [`Added ${added} domain${added === 1 ? "" : "s"}.`];
  const already = parsed.valid.length - added;
  if (already) parts.push(`${already} already on the list.`);
  if (parsed.duplicates) parts.push(`${parsed.duplicates} duplicate${parsed.duplicates === 1 ? "" : "s"} ignored.`);
  if (parsed.invalid.length) parts.push(`Not recognized: ${parsed.invalid.slice(0, 5).join(", ")}${parsed.invalid.length > 5 ? "…" : ""}`);
  if (parsed.truncated) parts.push("Only the first 500 were added.");
  return { message: parts.join(" ") };
}

export async function setApproval(_prev: ActionState, form: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const parsed = z
    .object({ orgId: uuid, approval: z.enum(["approved", "rejected", "pending"]), ids: z.array(uuid).min(1).max(500) })
    .safeParse({ orgId: form.get("orgId"), approval: form.get("approval"), ids: form.getAll("ids") });
  if (!parsed.success) return { error: "Select at least one domain." };
  const { orgId, approval, ids } = parsed.data;

  const { data, error } = await (await createClient())
    .from("domains")
    .update({
      approval,
      approved_by: approval === "approved" ? admin.id : null,
      approved_at: approval === "approved" ? new Date().toISOString() : null,
    })
    .eq("org_id", orgId)
    .in("id", ids)
    .select("hostname");
  if (error) return { error: "Couldn't update those domains." };
  await audit(admin.id, `domains.${approval}`, { orgId, type: "organization", id: orgId }, {
    hostnames: data?.map((d) => d.hostname) ?? [],
  });
  refresh();
  return { message: `${data?.length ?? 0} domain(s) marked ${approval}.` };
}

export async function removeDomain(form: FormData): Promise<void> {
  const admin = await requireAdmin();
  const orgId = uuid.parse(form.get("orgId"));
  const id = uuid.parse(form.get("id"));
  const { data } = await (await createClient())
    .from("domains").delete().eq("org_id", orgId).eq("id", id).select("hostname").maybeSingle();
  if (data) await audit(admin.id, "domains.remove", { orgId, type: "domain", id }, { hostname: data.hostname });
  refresh();
}

async function queueJob(kind: "discovery" | "org_full", orgId: string, adminId: string): Promise<ActionState> {
  const db = await createClient();
  const { data: active } = await db
    .from("scan_jobs").select("id").eq("org_id", orgId).eq("kind", kind)
    .in("status", ["queued", "running"]).limit(1);
  if (active?.length) return { error: "That job is already queued or running." };

  const { data, error } = await db
    .from("scan_jobs")
    .insert({ org_id: orgId, kind, requested_by: adminId, params: {} })
    .select("id").single();
  if (error || !data) return { error: "Couldn't queue the job." };
  await audit(adminId, `job.${kind}.queued`, { orgId, type: "scan_job", id: data.id });
  refresh();
  return { message: kind === "discovery" ? "Searching certificate logs. Results appear below in a minute or two." : "Full scan queued. Results appear below as each target finishes." };
}

export async function queueDiscovery(_prev: ActionState, form: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const orgId = uuid.safeParse(form.get("orgId"));
  if (!orgId.success) return { error: "Unknown organization." };
  return queueJob("discovery", orgId.data, admin.id);
}

export async function queueFullScan(_prev: ActionState, form: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const orgId = uuid.safeParse(form.get("orgId"));
  if (!orgId.success) return { error: "Unknown organization." };
  const { data: missing, error } = await (await createClient()).rpc("unattested_domains", { target_org: orgId.data });
  // Fail closed: if we can't confirm authorization, we don't scan.
  if (error || !missing) return { error: "Couldn't confirm the client's authorization. Please try again." };
  if (missing.length) {
    return { error: `The client hasn't confirmed authorization for ${missing.length} domain(s), e.g. ${missing.slice(0, 3).join(", ")}. Ask an owner to confirm in their portal.` };
  }
  return queueJob("org_full", orgId.data, admin.id);
}

export async function inviteUser(_prev: ActionState, form: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const parsed = z
    .object({ orgId: uuid, email: z.string().trim().toLowerCase().email(), role: z.enum(["client_owner", "client_viewer"]) })
    .safeParse({ orgId: form.get("orgId"), email: form.get("email"), role: form.get("role") });
  if (!parsed.success) return { error: "Enter a valid email and choose a role." };
  const { orgId, email, role } = parsed.data;

  // Inviting needs the service role; membership is then written as the admin (RLS).
  const svc = createAdminClient();
  let userId: string | undefined;
  const invited = await svc.auth.admin.inviteUserByEmail(email);
  if (invited.data.user) {
    userId = invited.data.user.id;
  } else {
    // Already has an account: find it and just add the membership.
    for (let page = 1; page <= 20 && !userId; page++) {
      const { data } = await svc.auth.admin.listUsers({ page, perPage: 1000 });
      userId = data.users.find((u) => u.email?.toLowerCase() === email)?.id;
      if (!data.users.length) break;
    }
    if (!userId) return { error: `Couldn't invite ${email}: ${invited.error?.message ?? "unknown error"}` };
  }

  const { error } = await (await createClient())
    .from("org_members")
    .upsert({ org_id: orgId, user_id: userId, role }, { onConflict: "org_id,user_id" });
  if (error) return { error: "Invitation sent, but adding them to the organization failed." };
  await audit(admin.id, "member.invite", { orgId, type: "user", id: userId }, { email, role });
  refresh();
  return { message: invited.data.user ? `Invitation sent to ${email}.` : `${email} already had an account and was added.` };
}

export async function consultantVerifyDomain(_prev: ActionState, form: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const parsed = z.object({ orgId: uuid, domainId: uuid, note: z.string().trim().min(5, "Say how ownership was confirmed.").max(300) })
    .safeParse({ orgId: form.get("orgId"), domainId: form.get("domainId"), note: form.get("note") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the fields." };
  const { orgId, domainId, note } = parsed.data;
  const { data, error } = await (await createClient()).from("domains").update({
    verified_at: new Date().toISOString(), verification_method: "consultant", verified_by: admin.id, verification_error: null,
  }).eq("id", domainId).eq("org_id", orgId).select("hostname").maybeSingle();
  if (error || !data) return { error: "Couldn't update that domain." };
  await audit(admin.id, "domain.verified_by_consultant", { orgId, type: "domain", id: domainId }, { hostname: data.hostname, note });
  refresh();
  return { message: `${data.hostname} marked verified.` };
}

export async function setMonitoringInterval(form: FormData): Promise<void> {
  const admin = await requireAdmin();
  const parsed = z.object({ orgId: uuid, days: z.coerce.number().int().min(1).max(90) })
    .safeParse({ orgId: form.get("orgId"), days: form.get("days") });
  if (!parsed.success) return;
  await (await createClient()).from("organizations").update({ monitoring_interval_days: parsed.data.days }).eq("id", parsed.data.orgId);
  await audit(admin.id, "org.monitoring_interval", { orgId: parsed.data.orgId, type: "organization", id: parsed.data.orgId }, { days: parsed.data.days });
  refresh();
}
