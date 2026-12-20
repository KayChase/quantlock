import type { Answers } from "@/config/questionnaire";
import type { ScanResult } from "@/lib/types/scan";

export type TargetInput = {
  id: string;
  hostname: string;
  port: number;
  protocol: "https" | "smtp";
  provider: string | null;
  /** Latest result, or null if never scanned. */
  result: ScanResult | null;
};

export type AssessmentInput = { orgName: string; targets: TargetInput[]; answers: Answers };
