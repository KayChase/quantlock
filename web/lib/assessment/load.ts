import "server-only";
import { createHash } from "node:crypto";
import type { Answers, AnswerValue } from "@/config/questionnaire";
import { WEIGHTS_VERSION } from "@/config/scoring";
import { generateRoadmap, planMerge, type StoredItem } from "@/lib/assessment/roadmap";
import { computeScore, type ScoreResult } from "@/lib/assessment/score";
import type { AssessmentInput, TargetInput } from "@/lib/assessment/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/types/database";
import type { ScanResult } from "@/lib/types/scan";
import { ok, allOk } from "@/lib/supabase/ok";

/**
 * Load everything the score and roadmap depend on, AS THE SIGNED-IN USER (RLS
 * decides what's visible). Returns null if the user can't see the org.
 */
type Db = Awaited<ReturnType<typeof createClient>> | ReturnType<typeof createAdminClient>;

export async function loadAssessment(
  orgId: string,
  client?: Db,
): Promise<{ input: AssessmentInput; resultIds: string[] } | null> {
  // Default: the signed-in user's client (RLS). The cron passes the service client.
  const db = client ?? (await createClient());
  const [org, targets, latest, answers, domains] = await allOk([
    db.from("organizations").select("id, name").eq("id", orgId).maybeSingle(),
    db.from("targets").select("id, hostname, port, protocol, provider, domain_id").eq("org_id", orgId).eq("enabled", true),
    db.from("latest_target_results").select("target_id, result_id, result").eq("org_id", orgId),
    db.from("questionnaire_answers").select("question_key, answer, is_unknown").eq("org_id", orgId),
    db.from("domains").select("id, hostname, approval").eq("org_id", orgId).eq("approval", "approved"),
  ]);
  if (!org) return null;

  const byTarget = new Map((latest ?? []).map((r) => [r.target_id, r]));
  const covered = new Set((targets ?? []).filter((t) => t.protocol === "https").map((t) => t.hostname));
  const tInputs: TargetInput[] = [
    ...(targets ?? []).filter((t) => t.protocol !== "ssh").map((t) => ({
      id: t.id,
      hostname: t.hostname,
      port: t.port,
      protocol: t.protocol as "https" | "smtp",
      provider: t.provider,
      result: (byTarget.get(t.id)?.result as unknown as ScanResult | undefined) ?? null,
    })),
    // Approved domains with no target yet haven't been scanned: they're gaps, not missing.
    ...(domains ?? []).filter((d) => !covered.has(d.hostname)).map((d) => ({
      id: `domain:${d.id}`, hostname: d.hostname, port: 443, protocol: "https" as const, provider: null, result: null,
    })),
  ];
  const ans: Answers = Object.fromEntries(
    (answers ?? []).map((a) => [a.question_key, { value: a.is_unknown ? null : (a.answer as AnswerValue), unknown: a.is_unknown }]),
  );
  return {
    input: { orgName: org.name, targets: tInputs, answers: ans },
    resultIds: (latest ?? []).map((r) => r.result_id).sort(),
  };
}

function inputsHash(input: AssessmentInput, resultIds: string[]): string {
  const stable = {
    v: WEIGHTS_VERSION,
    results: resultIds,
    targets: input.targets.map((t) => t.id).sort(),
    answers: Object.keys(input.answers).sort().map((k) => [k, input.answers[k]]),
  };
  return createHash("sha256").update(JSON.stringify(stable)).digest("hex");
}

export type AssessmentView = {
  input: AssessmentInput;
  score: ScoreResult;
};

/**
 * Compute the score and roadmap, and persist a snapshot if the inputs changed.
 * Persistence uses the service role (clients can't write scores or roadmap
 * wording) but only after loadAssessment proved the caller can see this org.
 */
export async function assessAndSnapshot(orgId: string, opts: { system?: boolean } = {}): Promise<AssessmentView | null> {
  // system: true is for the cron only (no user); it reads with the service role.
  const loaded = await loadAssessment(orgId, opts.system ? createAdminClient() : undefined);
  if (!loaded) return null;
  const { input, resultIds } = loaded;
  const score = computeScore(input);
  try {
    await persist(orgId, input, score, inputsHash(input, resultIds));
  } catch (err) {
    // The page can still show the freshly computed numbers; log loudly.
    console.error("assessment snapshot failed", err);
  }
  return { input, score };
}

async function persist(orgId: string, input: AssessmentInput, score: ScoreResult, hash: string) {
  const svc = createAdminClient();
  const existingScore = ok(await svc.from("scores").select("id").eq("org_id", orgId).eq("inputs_hash", hash).maybeSingle());
  if (existingScore) return; // nothing changed since the last complete snapshot

  const stored = ok(await svc.from("roadmap_items").select("id, rule_key, status, active, affected").eq("org_id", orgId));
  const plan = planMerge((stored ?? []) as StoredItem[], generateRoadmap(input));
  for (const batch of [plan.inserts, plan.updates]) {
    if (!batch.length) continue;
    const { error } = await svc.from("roadmap_items").upsert(
      batch.map((u) => ({ ...u, org_id: orgId })),
      { onConflict: "org_id,rule_key" },
    );
    if (error) throw error;
  }
  if (plan.resolve.length) {
    const { error } = await svc.from("roadmap_items")
      .update({ active: false, resolved_at: new Date().toISOString(), status: "done" })
      .in("id", plan.resolve);
    if (error) throw error;
  }
  if (plan.supersede.length) {
    // Regrouped, not fixed: hide it without claiming anything.
    const { error } = await svc.from("roadmap_items").update({ active: false, resolved_at: null }).in("id", plan.supersede);
    if (error) throw error;
  }

  // Written LAST: the score row marks a complete snapshot. If anything above failed,
  // the next view sees no row for this hash and retries the whole thing.
  const { error } = await svc.from("scores").upsert(
    { org_id: orgId, score: score.score, breakdown: score as unknown as { [key: string]: Json }, weights_version: score.version, inputs_hash: hash },
    { onConflict: "org_id,inputs_hash", ignoreDuplicates: true },
  );
  if (error) throw error;
}
