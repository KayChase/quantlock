"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { site } from "@/config/site";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth";
import { sendEmail } from "@/lib/email";
import { buildSnapshot } from "@/lib/report/build";
import { loadPdf, renderPdf, sha256, storePdf } from "@/lib/report/pdf";
import { renderReportHtml } from "@/lib/report/render";
import { draftExecutiveSummary } from "@/lib/report/summary";
import type { ReportSnapshot } from "@/lib/report/types";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/types/database";
import { publicSiteUrl } from "@/lib/urls";

export type ReportState = { error?: string; message?: string };
const uuid = z.string().uuid();

export async function createReportDraft(_prev: ReportState, form: FormData): Promise<ReportState> {
  const admin = await requireAdmin();
  const orgId = uuid.safeParse(form.get("orgId"));
  if (!orgId.success) return { error: "Unknown organization." };
  const snapshot = await buildSnapshot(orgId.data);
  if (!snapshot) return { error: "Couldn't load this organization's data." };
  const { data, error } = await (await createClient()).from("reports").insert({
    org_id: orgId.data,
    status: "draft",
    exec_summary: draftExecutiveSummary(snapshot),
    notes: "",
    snapshot: snapshot as unknown as { [k: string]: Json },
    generated_at: snapshot.generatedAt,
    created_by: admin.id,
  }).select("id").single();
  if (error || !data) return { error: "Couldn't create the draft." };
  await audit(admin.id, "report.draft", { orgId: orgId.data, type: "report", id: data.id });
  redirect(`/admin/reports/${data.id}`);
}

const textSchema = z.object({
  id: uuid,
  title: z.string().trim().min(1).max(150),
  execSummary: z.string().trim().min(1, "The executive summary can't be empty.").max(8000),
  notes: z.string().trim().max(8000),
});

export async function saveReport(_prev: ReportState, form: FormData): Promise<ReportState> {
  const admin = await requireAdmin();
  const parsed = textSchema.safeParse({ id: form.get("id"), title: form.get("title"), execSummary: form.get("execSummary"), notes: form.get("notes") ?? "" });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the fields." };
  const { id, title, execSummary, notes } = parsed.data;
  // The DB trigger refuses edits to published reports; this check gives a friendlier message.
  const { data, error } = await (await createClient()).from("reports")
    .update({ title, exec_summary: execSummary, notes }).eq("id", id).eq("status", "draft").select("org_id").maybeSingle();
  if (error || !data) return { error: "Couldn't save. Published reports can't be edited; create a new draft instead." };
  await audit(admin.id, "report.edit", { orgId: data.org_id, type: "report", id });
  refresh();
  return { message: "Saved. The preview has been updated." };
}

export async function publishReport(_prev: ReportState, form: FormData): Promise<ReportState> {
  const admin = await requireAdmin();
  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return { error: "Unknown report." };
  if (form.get("reviewed") !== "on") return { error: "Confirm you've reviewed the report first." };
  const db = await createClient();
  const { data: r } = await db.from("reports").select("id, org_id, status, title, exec_summary, notes, snapshot").eq("id", id.data).maybeSingle();
  if (!r) return { error: "Unknown report." };
  if (r.status === "published") return { error: "Already published." };

  const publishedAt = new Date().toISOString();
  const html = renderReportHtml(r.snapshot as unknown as ReportSnapshot, {
    title: r.title, execSummary: r.exec_summary ?? "", notes: r.notes ?? "", status: "published", publishedAt,
  });
  let pdf: Buffer;
  try {
    pdf = await renderPdf(html);
  } catch (err) {
    console.error("report render failed", err);
    return { error: "The PDF couldn't be generated. Is the scanner service running?" };
  }
  const path = `${r.org_id}/${r.id}.pdf`;
  try {
    await storePdf(path, pdf);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Couldn't store the PDF." };
  }
  const { error } = await db.from("reports").update({
    status: "published", published_at: publishedAt, pdf_path: path, pdf_sha256: sha256(pdf),
  }).eq("id", r.id).eq("status", "draft");
  if (error) return { error: "The PDF was generated but the report couldn't be marked published." };
  await audit(admin.id, "report.publish", { orgId: r.org_id, type: "report", id: r.id }, { sha256: sha256(pdf), bytes: pdf.length });
  refresh();
  return { message: `Published. The PDF is ${Math.round(pdf.length / 1024)} KB.` };
}

export async function sendReport(_prev: ReportState, form: FormData): Promise<ReportState> {
  const admin = await requireAdmin();
  const parsed = z.object({ id: uuid, to: z.array(z.string().email()).min(1, "Choose at least one recipient."), attach: z.boolean() })
    .safeParse({ id: form.get("id"), to: form.getAll("to"), attach: form.get("attach") === "on" });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the fields." };
  const { id, to, attach } = parsed.data;

  const db = await createClient();
  const { data: r } = await db.from("reports").select("id, org_id, status, title, pdf_path, organizations(name)").eq("id", id).maybeSingle();
  if (!r || r.status !== "published" || !r.pdf_path) return { error: "Publish the report before sending it." };

  // Only send to people who belong to this organization: never to arbitrary addresses.
  const { data: members } = await db.from("org_members").select("user_id").eq("org_id", r.org_id);
  const { data: profiles } = members?.length
    ? await db.from("profiles").select("email").in("id", members.map((m) => m.user_id))
    : { data: [] };
  const allowed = new Set((profiles ?? []).map((p) => p.email?.toLowerCase()).filter(Boolean));
  if (to.some((t) => !allowed.has(t.toLowerCase()))) return { error: "Reports can only be sent to members of this organization." };

  const orgName = r.organizations?.name ?? "your organization";
  const link = publicSiteUrl("/portal/reports");
  const attachments = [];
  if (attach) {
    const pdf = await loadPdf(r.pdf_path);
    if (!pdf) return { error: "Couldn't load the stored PDF." };
    attachments.push({ filename: `${orgName.replace(/[^\w.-]+/g, "-")}-readiness-report.pdf`, content: pdf, contentType: "application/pdf" });
  }
  const text = `Your ${r.title.toLowerCase()} for ${orgName} is ready.\n\nSign in to read and download it:\n${link}\n\n${attach ? "A copy is attached. It describes your security posture, so please don't forward it outside your organization.\n\n" : ""}${site.name}\n${site.disclaimer}`;
  const html = `<p>Your ${escapeHtml(r.title.toLowerCase())} for <strong>${escapeHtml(orgName)}</strong> is ready.</p>
<p><a href="${escapeHtml(link)}">Sign in to read and download it</a></p>
${attach ? "<p>A copy is attached. It describes your security posture, so please don't forward it outside your organization.</p>" : ""}
<p style="color:#666;font-size:12px">${escapeHtml(site.name)} · ${escapeHtml(site.disclaimer)}</p>`;

  const result = await sendEmail({ to, subject: `Your post-quantum readiness report is ready: ${orgName}`, html, text, attachments });
  if (!result.ok) return { error: `Not sent: ${result.error}` };
  await db.from("reports").update({ sent_at: new Date().toISOString(), sent_to: to }).eq("id", id);
  await audit(admin.id, "report.send", { orgId: r.org_id, type: "report", id }, { to, attach, via: result.via });
  refresh();
  return { message: `Sent to ${to.join(", ")}${result.via === "mailpit" ? " (development: caught by Mailpit)" : ""}.` };
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
