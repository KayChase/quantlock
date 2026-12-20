"use server";

import { headers } from "next/headers";
import { refresh } from "next/cache";
import { z } from "zod";
import { STATEMENT_VERSION, attestationStatement } from "@/lib/attestation";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { clientIp } from "@/lib/security";
import { createClient } from "@/lib/supabase/server";

export type PortalState = { error?: string; message?: string };


export async function attest(_prev: PortalState, form: FormData): Promise<PortalState> {
  const user = await requireUser();
  const orgId = z.string().uuid().safeParse(form.get("orgId"));
  if (!orgId.success) return { error: "Unknown organization." };
  if (form.get("confirm") !== "on") return { error: "Check the box to confirm." };

  const db = await createClient();
  const [{ data: org }, { data: domains }] = await Promise.all([
    db.from("organizations").select("name").eq("id", orgId.data).maybeSingle(),
    db.from("domains").select("hostname").eq("org_id", orgId.data).eq("approval", "approved").order("hostname"),
  ]);
  if (!org) return { error: "Unknown organization." };
  if (!domains?.length) return { error: "There are no domains to confirm yet." };

  const h = await headers();
  const ip = clientIp(h);
  // RLS only allows owners of this org to insert, and only as themselves.
  const { error } = await db.from("attestations").insert({
    org_id: orgId.data,
    user_id: user.id,
    statement_version: STATEMENT_VERSION,
    statement_text: attestationStatement(org.name),
    domains_snapshot: domains.map((d) => d.hostname),
    ip: ip === "unknown" ? null : ip,
    user_agent: h.get("user-agent")?.slice(0, 500) ?? null,
  });
  if (error) return { error: "Only an owner of this organization can confirm. Ask your consultant if that should be you." };
  await audit(user.id, "attestation.create", { orgId: orgId.data, type: "organization", id: orgId.data }, {
    domains: domains.length,
    statement_version: STATEMENT_VERSION,
  });
  refresh();
  return { message: "Thank you. Your consultant can now run the assessment." };
}
