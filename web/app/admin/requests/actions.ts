"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

const schema = z.object({ id: z.string().uuid(), status: z.enum(["new", "contacted", "closed"]) });

export async function setRequestStatus(form: FormData): Promise<void> {
  const admin = await requireAdmin();
  const parsed = schema.safeParse({ id: form.get("id"), status: form.get("status") });
  if (!parsed.success) return;
  const { id, status } = parsed.data;
  // RLS also restricts this to platform admins.
  const { error } = await (await createClient()).from("audit_requests").update({
    status,
    handled_at: status === "new" ? null : new Date().toISOString(),
    handled_by: status === "new" ? null : admin.id,
  }).eq("id", id);
  if (error) throw new Error(`Couldn't update the request (${error.code})`);
  await audit(admin.id, "audit_request.status", { type: "audit_request", id }, { status });
  refresh();
}
