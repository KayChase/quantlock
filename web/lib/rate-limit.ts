import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/** Returns true if allowed. Fails CLOSED: if the limiter is down, deny. */
export async function hit(bucket: string, windowSeconds: number, max: number): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("rate_limit_hit", {
    p_bucket: bucket,
    p_window_seconds: windowSeconds,
    p_max: max,
  });
  if (error) {
    console.error("rate limiter error", error.message);
    return false;
  }
  return data === true;
}
