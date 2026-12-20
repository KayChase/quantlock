import type { Answers } from "@/config/questionnaire";
import { makeResult } from "@/lib/free-check/fixtures";
import type { TargetInput } from "./types";

type Opts = Parameters<typeof makeResult>[0] & { protocol?: "https" | "smtp"; provider?: string | null; never?: boolean };

let n = 0;
export function target(o: Opts = {}): TargetInput {
  n++;
  const protocol = o.protocol ?? "https";
  const result = o.never ? null : { ...makeResult(o), protocol, hostname: `h${n}.example.org` };
  return { id: `t${n}`, hostname: `h${n}.example.org`, port: protocol === "smtp" ? 25 : 443, protocol, provider: o.provider ?? null, result };
}

/** Every visible question answered; no sensitive data (urgency 1.0). */
export const fullAnswersNoSensitive: Answers = {
  sensitive_data: { value: ["none"], unknown: false },
  email_provider: { value: "google", unknown: false },
  web_host: { value: "Squarespace", unknown: false },
  it_support: { value: "in_house", unknown: false },
  vpn: { value: "no", unknown: false },
  cloud_storage: { value: ["google_drive"], unknown: false },
  payments: { value: "no", unknown: false },
  vendors: { value: [{ name: "PowerSchool", category: "student_information" }], unknown: false },
  regulations: { value: ["none"], unknown: false },
};

export const withSensitive = (years: "lt2" | "2to10" | "gt10" | null): Answers => ({
  ...fullAnswersNoSensitive,
  sensitive_data: { value: ["student"], unknown: false },
  confidentiality_years: years ? { value: years, unknown: false } : { value: null, unknown: true },
});
