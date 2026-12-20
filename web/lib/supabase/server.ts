import "server-only";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { supabaseEnv } from "@/lib/env";
import type { Database } from "@/lib/types/database";

// Request-scoped client: acts as the signed-in user, so RLS applies.
export async function createClient() {
  // Session handling reads the clock; tell Next.js this is request-time work so it
  // never tries to prerender it (with Cache Components that silently blanks the page).
  await connection();
  const env = supabaseEnv();
  const cookieStore = await cookies();
  return createServerClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component where cookies are read-only; the
          // proxy/middleware refreshes the session instead.
        }
      },
    },
  });
}
