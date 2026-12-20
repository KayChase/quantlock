import { connection } from "next/server";
import { getSessionUser } from "@/lib/auth";

export type AccountTarget = { href: string; label: string };

export const SIGNED_OUT: AccountTarget = { href: "/login", label: "Client login" };

/** Where the header's account link points: the login page for visitors, the admin
 *  area for consultants and the portal for signed-in clients. Never throws: a
 *  failed lookup just shows the login link. */
export async function accountTarget(): Promise<AccountTarget> {
  await connection();
  try {
    const user = await getSessionUser();
    if (!user) return SIGNED_OUT;
    return user.isAdmin ? { href: "/admin", label: "Admin" } : { href: "/portal", label: "My portal" };
  } catch {
    return SIGNED_OUT;
  }
}
