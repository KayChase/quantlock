import "server-only";
import { headers } from "next/headers";
import { clientIp } from "@/lib/security";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/types/database";

/** Append to the audit log as the signed-in user (RLS requires actor = self). */
export async function audit(
  actorId: string,
  action: string,
  entity: { orgId?: string | null; type?: string; id?: string },
  metadata: Record<string, Json> = {},
): Promise<void> {
  const ip = clientIp(await headers());
  const { error } = await (await createClient()).from("audit_log").insert({
    actor_id: actorId,
    org_id: entity.orgId ?? null,
    action,
    entity: entity.type ?? null,
    entity_id: entity.id ?? null,
    metadata,
    ip: ip === "unknown" ? null : ip,
  });
  // An action that can't be audited is still done; make the gap loud in logs.
  if (error) console.error("AUDIT WRITE FAILED", action, error.message);
}
