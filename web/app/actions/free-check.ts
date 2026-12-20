"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { runFreeCheck } from "@/lib/free-check/run";
import { normalizeHostname } from "@/lib/hostname";
import { clientIp } from "@/lib/security";

export type FormState = { error?: string };

export async function startFreeCheck(_prev: FormState, form: FormData): Promise<FormState> {
  // Honeypot: real people never see or fill this field.
  if (form.get("company_website")) return { error: "Something went wrong. Please try again." };

  const hostname = normalizeHostname(String(form.get("domain") ?? ""));
  if (!hostname) return { error: "Enter a domain name like yourschool.org." };

  const outcome = await runFreeCheck(hostname, clientIp(await headers()));
  if (!outcome.ok) return { error: outcome.message };
  redirect(`/check/${outcome.id}`);
}
