"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { type Answers, questions } from "@/config/questionnaire";
import { assessAndSnapshot } from "@/lib/assessment/load";
import { sanitizeAnswer, vendorsFromAnswers, visibleQuestions } from "@/lib/assessment/questionnaire";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/types/database";

export type SaveState = { error?: string; message?: string; fieldErrors?: Record<string, string> };

export async function saveQuestionnaire(_prev: SaveState, form: FormData): Promise<SaveState> {
  const user = await requireUser();
  const orgId = z.string().uuid().safeParse(form.get("orgId"));
  if (!orgId.success) return { error: "Unknown organization." };
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(String(form.get("payload") ?? "{}"));
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error();
  } catch {
    return { error: "Something went wrong reading your answers. Please try again." };
  }

  // Validate every answer against the config; drop anything unknown.
  const answers: Answers = {};
  const fieldErrors: Record<string, string> = {};
  for (const q of questions) {
    if (!(q.key in raw) || raw[q.key] === null || raw[q.key] === "") continue;
    const s = sanitizeAnswer(q, raw[q.key]);
    if ("error" in s) fieldErrors[q.key] = s.error;
    else answers[q.key] = s;
  }
  if (Object.keys(fieldErrors).length) return { error: "Some answers need another look.", fieldErrors };

  // Only questions still visible after skip logic are kept.
  const visible = new Set(visibleQuestions(answers).map((q) => q.key));
  const db = await createClient();
  const rows = Object.entries(answers)
    .filter(([k]) => visible.has(k))
    .map(([k, a]) => ({
      org_id: orgId.data, question_key: k, answer: (a!.value ?? null) as Json, is_unknown: a!.unknown,
      updated_by: user.id, updated_at: new Date().toISOString(),
    }));
  if (rows.length) {
    const { error } = await db.from("questionnaire_answers").upsert(rows, { onConflict: "org_id,question_key" });
    if (error) return { error: "Couldn't save your answers. Are you signed in to the right organization?" };
  }
  const stale = questions.map((q) => q.key).filter((k) => !visible.has(k) || !(k in answers));
  if (stale.length) await db.from("questionnaire_answers").delete().eq("org_id", orgId.data).in("question_key", stale);

  // Keep the vendor email list in step with the answers (keeps "sent" marks on vendors that remain).
  const wanted = vendorsFromAnswers(Object.fromEntries(Object.entries(answers).filter(([k]) => visible.has(k))));
  const { data: existing } = await db.from("vendors").select("id, name, category").eq("org_id", orgId.data);
  const key = (n: string, c: string | null) => `${n.toLowerCase()}|${c ?? ""}`;
  const wantedKeys = new Set(wanted.map((v) => key(v.name, v.category)));
  const have = new Set((existing ?? []).map((v) => key(v.name, v.category)));
  const toInsert = wanted.filter((v) => !have.has(key(v.name, v.category)));
  const toDelete = (existing ?? []).filter((v) => !wantedKeys.has(key(v.name, v.category))).map((v) => v.id);
  if (toInsert.length) await db.from("vendors").insert(toInsert.map((v) => ({ ...v, org_id: orgId.data })));
  if (toDelete.length) await db.from("vendors").delete().in("id", toDelete);

  await audit(user.id, "questionnaire.save", { orgId: orgId.data, type: "organization", id: orgId.data }, { answered: rows.length });
  await assessAndSnapshot(orgId.data);
  refresh();
  return { message: "Saved. Your score and roadmap have been updated." };
}

export async function setRoadmapStatus(form: FormData): Promise<void> {
  const user = await requireUser();
  const parsed = z.object({ id: z.string().uuid(), status: z.enum(["not_started", "in_progress", "done"]) })
    .safeParse({ id: form.get("id"), status: form.get("status") });
  if (!parsed.success) return;
  // RLS + trigger: members may change status only, and only in their own org.
  const { data } = await (await createClient())
    .from("roadmap_items").update({ status: parsed.data.status }).eq("id", parsed.data.id).select("org_id, rule_key").maybeSingle();
  if (data) await audit(user.id, "roadmap.status", { orgId: data.org_id, type: "roadmap_item", id: parsed.data.id }, { status: parsed.data.status, rule: data.rule_key });
  refresh();
}

export async function setVendorSent(form: FormData): Promise<void> {
  const user = await requireUser();
  const parsed = z.object({ id: z.string().uuid(), sent: z.enum(["true", "false"]) })
    .safeParse({ id: form.get("id"), sent: form.get("sent") });
  if (!parsed.success) return;
  const { data } = await (await createClient())
    .from("vendors").update({ email_marked_sent_at: parsed.data.sent === "true" ? new Date().toISOString() : null })
    .eq("id", parsed.data.id).select("org_id, name").maybeSingle();
  if (data) await audit(user.id, "vendor.marked_sent", { orgId: data.org_id, type: "vendor", id: parsed.data.id }, { sent: parsed.data.sent === "true", name: data.name });
  refresh();
}
