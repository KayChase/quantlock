import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ScanResult } from "@/lib/types/scan";
import { ok } from "@/lib/supabase/ok";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type LoadedCheck =
  | { state: "not_found" }
  | { state: "expired"; hostname: string }
  | {
      state: "ready";
      id: string;
      hostname: string;
      createdAt: string;
      expiresAt: string;
      result: ScanResult;
    };

export async function loadFreeCheck(id: string): Promise<LoadedCheck> {
  if (!UUID_RE.test(id)) return { state: "not_found" };
  const data = ok(await createAdminClient()
    .from("free_checks")
    .select(
      "id, hostname, created_at, expires_at, scan_jobs(scan_results(result, checked_at))",
    )
    .eq("id", id)
    .maybeSingle());
  if (!data) return { state: "not_found" };
  if (new Date(data.expires_at) < new Date())
    return { state: "expired", hostname: data.hostname };

  const result = data.scan_jobs?.scan_results?.[0]?.result as unknown as
    ScanResult | undefined;
  if (!result) return { state: "not_found" };
  return {
    state: "ready",
    id: data.id,
    hostname: data.hostname,
    createdAt: data.created_at,
    expiresAt: data.expires_at,
    result,
  };
}
