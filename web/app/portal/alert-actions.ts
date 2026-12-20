"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export async function markAlertsRead(form: FormData): Promise<void> {
  await requireUser();
  const ids = z.array(z.string().uuid()).max(200).safeParse(form.getAll("id"));
  if (!ids.success || !ids.data.length) return;
  // RLS + trigger: members can only set read_at, only in their own org.
  await (await createClient()).from("alerts").update({ read_at: new Date().toISOString() }).in("id", ids.data).is("read_at", null);
  refresh();
}
