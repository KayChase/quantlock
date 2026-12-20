import type { Milestone } from "@/config/regulatory-timeline";
import type { RoadmapDraft } from "@/lib/assessment/roadmap";
import type { ScoreResult } from "@/lib/assessment/score";

/** Everything a report shows, frozen when the draft is created. Rendering reads ONLY this. */
export type ReportSnapshot = {
  version: 1;
  org: { name: string; sector: string | null };
  generatedAt: string;
  score: ScoreResult;
  roadmap: Omit<RoadmapDraft, "ownerName">[];
  assets: AssetRow[];
  vendors: { name: string; category: string | null; subject: string; body: string }[];
  sensitive: { data: string[]; years: string | null; regulations: string[] };
  timeline: Milestone[];
  scan: { firstCheckedAt: string | null; lastCheckedAt: string | null; scannerVersions: string[]; opensslVersions: string[] };
};

export type AssetRow = {
  hostname: string;
  port: number;
  kind: "Website" | "Email server";
  provider: string | null;
  posture: "pq_ready" | "tls13_no_pq" | "legacy" | "unreachable" | "not_checked";
  checkedAt: string | null;
  tech: {
    tls: Record<string, boolean | null>;
    pqGroups: string[];
    negotiatedGroup: string | null;
    cert: { keyType: string; keySize: number | null; issuer: string; expires: string; trusted: boolean | null; hostnameMatch: boolean | null } | null;
    hsts: string | null;
    weakCiphers: number | null;
    ciphersChecked: boolean;
    note: string | null;
  };
};
