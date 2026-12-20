"use server";

import { headers } from "next/headers";
import { auditRequestSchema, fieldErrors, notificationEmail } from "@/lib/audit-request";
import { sendEmail } from "@/lib/email";
import { hit } from "@/lib/rate-limit";
import { clientIp, hmac } from "@/lib/security";
import { createAdminClient } from "@/lib/supabase/admin";
import { publicSiteUrl } from "@/lib/urls";

export type AuditRequestState = {
  ok?: boolean;
  error?: string;
  fields?: Record<string, string>;
  /** What the visitor typed, echoed back so a failed submit doesn't wipe the form. */
  values?: Record<string, string>;
  attempt?: number;
};

const FIELDS = ["orgName", "sector", "website", "contactName", "contactEmail", "role", "message"] as const;

/**
 * Public, unauthenticated. Abuse controls: honeypot field, per-IP limits, strict
 * validation, and NO email to the address the visitor typed (otherwise anyone could
 * use this form to send our email to strangers). Only the consultant is notified.
 */
export async function requestAudit(prev: AuditRequestState, form: FormData): Promise<AuditRequestState> {
  const values = Object.fromEntries(FIELDS.map((k) => [k, String(form.get(k) ?? "").slice(0, 2000)]));
  const fail = (s: Omit<AuditRequestState, "values" | "attempt">): AuditRequestState => ({ ...s, values, attempt: (prev.attempt ?? 0) + 1 });
  if (form.get("company_website")) return fail({ error: "Something went wrong. Please try again." });

  const parsed = auditRequestSchema.safeParse(values);
  if (!parsed.success) return fail({ error: "Please check the highlighted fields.", fields: fieldErrors(parsed.error) });

  const ipHash = hmac("ip", clientIp(await headers()));
  if (!(await hit(`audit-request:ip:${ipHash}`, 3600, 3)) || !(await hit(`audit-request:ip-day:${ipHash}`, 86_400, 10))) {
    return fail({ error: "You've sent several requests already. We'll be in touch; if it's urgent, email us." });
  }

  const r = parsed.data;
  const { error } = await createAdminClient().from("audit_requests").insert({
    org_name: r.orgName,
    sector: r.sector,
    website: r.website,
    contact_name: r.contactName,
    contact_email: r.contactEmail,
    role: r.role,
    message: r.message,
    ip_hash: ipHash,
  });
  if (error) {
    console.error("audit request insert failed", error.code, error.message);
    return fail({ error: "Something went wrong on our side. Please try again in a minute." });
  }

  // The request is saved either way; a failed notification only delays our reply.
  const to = (process.env.AUDIT_REQUEST_NOTIFY || process.env.NEXT_PUBLIC_CONTACT_EMAIL || "")
    .split(",").map((s) => s.trim()).filter(Boolean);
  if (to.length) {
    const sent = await sendEmail({ to, ...notificationEmail(r, publicSiteUrl("/admin/requests")) });
    if (!sent.ok) console.error("audit request notification failed", sent.error);
  } else {
    console.warn("audit request saved, but AUDIT_REQUEST_NOTIFY / NEXT_PUBLIC_CONTACT_EMAIL is not set");
  }
  return { ok: true };
}
