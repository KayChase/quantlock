import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

// Data Access Layer for "who is this?". Pages call these inside <Suspense>.
// The database enforces the same rules again through RLS.

export type SessionUser = { id: string; email: string; isAdmin: boolean; name: string | null };

export async function getSessionUser(): Promise<SessionUser | null> {
  const supabase = await createClient();
  // getUser() verifies the token with the auth server; getSession() alone would trust the cookie.
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  const { data: profile } = await supabase
    .from("profiles")
    .select("is_platform_admin, full_name")
    .eq("id", data.user.id)
    .maybeSingle();
  return {
    id: data.user.id,
    email: data.user.email ?? "",
    isAdmin: profile?.is_platform_admin === true,
    name: profile?.full_name ?? null,
  };
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (!user.isAdmin) redirect("/portal");
  return user;
}
