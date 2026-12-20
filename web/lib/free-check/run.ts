import "server-only";
import { freeCheckLimits as L } from "@/config/limits";
import { gradeResult } from "@/lib/free-check/grade";
import { hit } from "@/lib/rate-limit";
import { scanHost } from "@/lib/scanner";
import { hmac } from "@/lib/security";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/lib/types/database";
import type { ScanResult } from "@/lib/types/scan";
import { ok } from "@/lib/supabase/ok";

type ResultStatus = Database["public"]["Enums"]["result_status"];
export type RunOutcome =
  { ok: true; id: string } | { ok: false; message: string };

const DB_STATUS: Record<ScanResult["status"], ResultStatus> = {
  ok: "ok",
  unreachable: "unreachable",
  blocked: "blocked",
  invalid: "error",
  no_tls: "error",
  error: "error",
};

/**
 * One public free check. Order matters:
 * 1. per-IP limits (cheap, stops abuse early)
 * 2. reuse a recent result for the same host (never re-scan within 15 min)
 * 3. per-target + global limits, then log the job BEFORE contacting the target
 */
export async function runFreeCheck(
  hostname: string,
  ip: string,
): Promise<RunOutcome> {
  const db = createAdminClient();
  const ipHash = hmac("ip", ip);

  if (
    !(await hit(`free:ip:h:${ipHash}`, 3600, L.perIpPerHour)) ||
    !(await hit(`free:ip:d:${ipHash}`, 86400, L.perIpPerDay))
  ) {
    return {
      ok: false,
      message: "You've run several checks recently. Please try again later.",
    };
  }

  const since = new Date(
    Date.now() - L.reuseResultForMinutes * 60_000,
  ).toISOString();
  const recent = ok(await db
    .from("free_checks")
    .select("job_id, grade, scan_jobs!inner(status)")
    .eq("hostname", hostname)
    .eq("scan_jobs.status", "succeeded")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle());

  if (recent?.job_id) {
    return insertFreeCheck(hostname, ipHash, recent.job_id, recent.grade);
  }

  if (
    !(await hit(`free:target:${hostname}`, 3600, L.perTargetPerHour)) ||
    !(await hit("free:global", 3600, L.globalPerHour))
  ) {
    return {
      ok: false,
      message:
        "We're limiting checks for this site right now. Try again later.",
    };
  }

  // The job row is the audit log: who asked to scan what, and when.
  const { data: job, error: jobErr } = await db
    .from("scan_jobs")
    .insert({
      kind: "free_check",
      status: "running",
      params: { hostname, profile: "quick" },
      requester_ip: ip === "unknown" ? null : ip,
      started_at: new Date().toISOString(),
      attempts: 1,
    })
    .select("id")
    .single();
  if (jobErr || !job) {
    console.error("could not create scan job", jobErr?.message);
    return {
      ok: false,
      message: "Something went wrong on our side. Please try again.",
    };
  }

  const scan = await scanHost(
    hostname,
    "quick",
    `free-check:${ipHash.slice(0, 16)}`,
  );
  if (!scan.ok) {
    await db
      .from("scan_jobs")
      .update({
        status: "failed",
        error: scan.message,
        finished_at: new Date().toISOString(),
      })
      .eq("id", job.id);
    return { ok: false, message: scan.message };
  }

  const r = scan.result;
  const { evidence, ...resultWithoutEvidence } = r;
  const { data: stored, error: resErr } = await db
    .from("scan_results")
    .insert({
      job_id: job.id,
      hostname: r.hostname,
      port: r.port,
      protocol: "https",
      resolved_ip: r.connected_ip,
      status: DB_STATUS[r.status],
      // Interfaces lack an index signature, so TS can't see they're JSON; they are.
      result: resultWithoutEvidence as unknown as { [key: string]: Json },
      checked_at: r.checked_at,
      scanner_version: r.scanner_version,
      openssl_version: r.openssl_version,
    })
    .select("id")
    .single();
  if (resErr || !stored) {
    console.error("could not store scan result", resErr?.message);
    await db
      .from("scan_jobs")
      .update({ status: "failed", error: "store failed" })
      .eq("id", job.id);
    return {
      ok: false,
      message: "Something went wrong on our side. Please try again.",
    };
  }
  if (evidence.length) {
    const { error: evErr } = await db.from("scan_evidence").insert(
      evidence.map((e) => ({
        result_id: stored.id,
        check_name: e.check,
        command: e.command,
        raw_output: e.output,
      })),
    );
    if (evErr) console.error("could not store evidence", evErr.message);
  }
  await db
    .from("scan_jobs")
    .update({ status: "succeeded", finished_at: new Date().toISOString() })
    .eq("id", job.id);

  return insertFreeCheck(hostname, ipHash, job.id, gradeResult(r).grade);
}

async function insertFreeCheck(
  hostname: string,
  ipHash: string,
  jobId: string,
  grade: string | null,
): Promise<RunOutcome> {
  const { data, error } = await createAdminClient()
    .from("free_checks")
    .insert({
      hostname,
      job_id: jobId,
      ip_hash: ipHash,
      grade,
      expires_at: new Date(
        Date.now() + L.resultTtlDays * 86_400_000,
      ).toISOString(),
    })
    .select("id")
    .single();
  if (error || !data) {
    console.error("could not store free check", error?.message);
    return {
      ok: false,
      message: "Something went wrong on our side. Please try again.",
    };
  }
  return { ok: true, id: data.id };
}
