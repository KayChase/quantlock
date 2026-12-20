import "server-only";
import { redirect } from "next/navigation";
import { requireUser, type SessionUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ok } from "@/lib/supabase/ok";

export type Membership = { orgId: string; orgName: string; role: "client_owner" | "client_viewer" };

/** The signed-in client's organizations (RLS only returns their own), and the one in view. */
export async function currentOrg(orgParam?: string): Promise<{ user: SessionUser; current: Membership | null; all: Membership[] }> {
  const user = await requireUser();
  const data = ok(await (await createClient())
    .from("org_members").select("org_id, role, organizations(name)").eq("user_id", user.id));
  const all: Membership[] = (data ?? []).map((m) => ({ orgId: m.org_id, orgName: m.organizations?.name ?? "", role: m.role }));
  if (!all.length && user.isAdmin) redirect("/admin");
  return { user, current: all.find((m) => m.orgId === orgParam) ?? all[0] ?? null, all };
}

export const withOrg = (path: string, orgId: string, multi: boolean) =>
  multi ? `${path}${path.includes("?") ? "&" : "?"}org=${orgId}` : path;
