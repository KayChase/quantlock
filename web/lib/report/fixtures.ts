import { milestones } from "@/config/regulatory-timeline";
import { fullAnswersNoSensitive, target, withSensitive } from "@/lib/assessment/fixtures";
import { generateRoadmap } from "@/lib/assessment/roadmap";
import { computeScore } from "@/lib/assessment/score";
import type { ReportSnapshot } from "@/lib/report/types";

export function makeSnapshot(opts: { orgName?: string; longRetention?: boolean; unreachable?: boolean } = {}): ReportSnapshot {
  const targets = opts.unreachable
    ? [target({ status: "unreachable" })]
    : [target(), target({ pq: false, legacy: true }), target({ protocol: "smtp", pq: false, provider: "Google Workspace" }), target({ status: "unreachable" })];
  const answers = opts.longRetention ? withSensitive("gt10") : fullAnswersNoSensitive;
  const input = { orgName: opts.orgName ?? "Springfield Schools", targets, answers };
  return {
    version: 1,
    org: { name: input.orgName, sector: "school" },
    generatedAt: "2026-11-17T12:00:00Z",
    score: computeScore(input),
    roadmap: generateRoadmap(input).map(({ ownerName, ...r }) => { void ownerName; return r; }),
    assets: targets.map((t) => ({
      hostname: t.hostname, port: t.port, kind: t.protocol === "smtp" ? "Email server" : "Website", provider: t.provider,
      posture: t.result?.status === "unreachable" ? "unreachable" : t.result?.pq.supported ? "pq_ready" : "tls13_no_pq",
      checkedAt: t.result?.checked_at ?? null,
      tech: { tls: { "TLSv1.3": true }, pqGroups: [], negotiatedGroup: null, cert: null, hsts: null, weakCiphers: null, ciphersChecked: false, note: null },
    })),
    vendors: [{ name: "PowerSchool", category: "student_information", subject: "Post-quantum plans", body: "Hello PowerSchool team" }],
    sensitive: { data: opts.longRetention ? ["student"] : ["none"], years: opts.longRetention ? "gt10" : null, regulations: [] },
    timeline: milestones,
    scan: { firstCheckedAt: "2026-11-17T07:22:00Z", lastCheckedAt: "2026-11-17T07:25:00Z", scannerVersions: ["0.2.0"], opensslVersions: ["OpenSSL 3.5.7"] },
  };
}
