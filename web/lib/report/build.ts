import "server-only";
import { milestones } from "@/config/regulatory-timeline";
import { assessAndSnapshot } from "@/lib/assessment/load";
import { generateRoadmap } from "@/lib/assessment/roadmap";
import { reachOf } from "@/lib/assessment/score";
import { vendorEmail } from "@/lib/assessment/vendor-email";
import type { AssetRow, ReportSnapshot } from "@/lib/report/types";
import type { ScanResult } from "@/lib/types/scan";
import { createClient } from "@/lib/supabase/server";

/** Freeze the current assessment into a report snapshot. Runs as the signed-in admin (RLS). */
export async function buildSnapshot(orgId: string): Promise<ReportSnapshot | null> {
  const view = await assessAndSnapshot(orgId);
  if (!view) return null;
  const db = await createClient();
  const [{ data: org }, { data: vendors }] = await Promise.all([
    db.from("organizations").select("name, sector").eq("id", orgId).maybeSingle(),
    db.from("vendors").select("name, category").eq("org_id", orgId).order("category").order("name"),
  ]);
  if (!org) return null;
  const { input, score } = view;

  const assets: AssetRow[] = input.targets.map((t): AssetRow => {
    const r = t.result;
    const reach = reachOf(t);
    const leaf = r?.certificate.leaf;
    return {
      hostname: t.hostname,
      port: t.port,
      kind: t.protocol === "smtp" ? "Email server" : "Website",
      provider: t.protocol === "smtp" ? t.provider : (r?.hosting.provider ?? null),
      posture: reach === "reachable" ? (r!.posture === "unreachable" ? "not_checked" : r!.posture) : reach === "unreachable" ? "unreachable" : "not_checked",
      checkedAt: r?.checked_at ?? null,
      tech: {
        tls: Object.fromEntries((r?.tls_versions.results ?? []).map((v) => [v.version, v.supported])),
        pqGroups: (r?.pq.groups ?? []).filter((g) => g.supported).map((g) => g.group),
        negotiatedGroup: r?.default_handshake.negotiated_group ?? null,
        cert: leaf ? {
          keyType: leaf.key_type, keySize: leaf.key_size, issuer: leaf.issuer, expires: leaf.not_after,
          trusted: r!.certificate.trusted, hostnameMatch: r!.certificate.hostname_match,
        } : null,
        hsts: r?.http.hsts ?? null,
        weakCiphers: weakCipherCount(r),
        ciphersChecked: (r ? (r as Partial<ScanResult>).legacy_crypto?.state : undefined) === "completed",
        note: reach === "reachable" ? null : (r?.status_detail ?? "Not scanned yet"),
      },
    };
  }).sort((a, b) => a.kind.localeCompare(b.kind) || a.hostname.localeCompare(b.hostname));

  const results = input.targets.map((t) => t.result).filter((r) => r !== null);
  const times = results.map((r) => r!.checked_at).sort();
  const a = input.answers;
  return {
    version: 1,
    org: { name: org.name, sector: org.sector },
    generatedAt: new Date().toISOString(),
    score,
    roadmap: generateRoadmap(input).map(({ ownerName, ...r }) => { void ownerName; return r; }),
    assets,
    vendors: (vendors ?? []).map((v) => ({ name: v.name, category: v.category, ...vendorEmail(v.name, v.category, org.name) })),
    sensitive: {
      data: a.sensitive_data?.unknown ? [] : ((a.sensitive_data?.value as string[] | undefined) ?? []),
      years: a.confidentiality_years?.unknown ? null : ((a.confidentiality_years?.value as string | undefined) ?? null),
      regulations: (a.regulations?.value as string[] | undefined) ?? [],
    },
    timeline: milestones,
    scan: {
      firstCheckedAt: times[0] ?? null,
      lastCheckedAt: times.at(-1) ?? null,
      scannerVersions: [...new Set(results.map((r) => r!.scanner_version))],
      opensslVersions: [...new Set(results.map((r) => r!.openssl_version.split(" (")[0]))],
    },
  };
}

/** Weak suites the server accepted, from the raw-ClientHello probe. The older
 *  OpenSSL-based enumeration couldn't offer RC4/3DES/export at all, so results
 *  without legacy_crypto report null ("not checked"), never 0. */
function weakCipherCount(r: ScanResult | null | undefined): number | null {
  const lc = r ? (r as Partial<ScanResult>).legacy_crypto : undefined;
  if (!lc || lc.state !== "completed") return null;
  return lc.families.reduce((n, f) => n + f.accepted.length, 0);
}
