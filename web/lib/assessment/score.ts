import type { Answers } from "@/config/questionnaire";
import { type ComponentKey, WEIGHTS_VERSION, bands, components, emailCredit, urgency } from "@/config/scoring";
import { visibleQuestions } from "@/lib/assessment/questionnaire";
import type { AssessmentInput, TargetInput } from "@/lib/assessment/types";

export type ComponentResult = {
  key: ComponentKey;
  label: string;
  weight: number;
  /** 0–100, or null when there's nothing to measure (then it's left out). */
  value: number | null;
  effectiveWeight: number;
  detail: string;
};

export type ScoreResult = {
  score: number | null;
  band: string | null;
  reason: string | null;
  base: number | null;
  urgency: { multiplier: number; reason: string };
  components: ComponentResult[];
  counts: { websites: number; websitesReachable: number; mail: number; mailReachable: number; gaps: number; unknownAnswers: number };
  version: string;
};

export type Reach = "reachable" | "unreachable" | "not_checked";

export function reachOf(t: TargetInput): Reach {
  const s = t.result?.status;
  if (s === "ok" || s === "no_tls") return "reachable";
  if (s === "unreachable") return "unreachable";
  return "not_checked"; // never scanned, blocked, invalid, or scanner error: unknown, not a pass
}

const tls13Of = (t: TargetInput) =>
  t.result?.tls_versions.results.find((v) => v.version === "TLSv1.3")?.supported === true;

function emailScore(t: TargetInput): number {
  const r = t.result!;
  if (r.status === "no_tls") return emailCredit.none;
  if (r.pq.supported === true) return emailCredit.pq;
  if (tls13Of(t)) return emailCredit.tls13;
  return r.tls_versions.results.some((v) => v.supported) ? emailCredit.tls : emailCredit.none;
}

export function urgencyOf(answers: Answers): { multiplier: number; reason: string } {
  const data = answers.sensitive_data;
  if (!data || data.unknown) return urgency.unknownData;
  if ((data.value as string[]).includes("none")) return urgency.none;
  const years = answers.confidentiality_years;
  if (!years || years.unknown) return urgency.unknownRetention;
  return years.value === "gt10" ? urgency.long : years.value === "2to10" ? urgency.medium : urgency.short;
}

const pct = (n: number, d: number) => (d === 0 ? null : (100 * n) / d);
const round1 = (x: number) => Math.round(x * 10) / 10;

export function computeScore(input: AssessmentInput): ScoreResult {
  const web = input.targets.filter((t) => t.protocol === "https");
  const mail = input.targets.filter((t) => t.protocol === "smtp");
  const webUp = web.filter((t) => reachOf(t) === "reachable");
  const mailUp = mail.filter((t) => reachOf(t) === "reachable");

  // A connected site with no TLS at all fails every web check.
  const pqCount = webUp.filter((t) => t.result!.pq.supported === true).length;
  const tls13Count = webUp.filter(tls13Of).length;
  const legacyOff = webUp.filter((t) => t.result!.status === "ok" && t.result!.tls_versions.legacy_enabled === false).length;

  const visible = visibleQuestions(input.answers);
  const unknownAnswers = visible.filter((q) => !input.answers[q.key] || input.answers[q.key]!.unknown).length;
  const targetGaps = input.targets.filter((t) => reachOf(t) !== "reachable").length;
  const gaps = targetGaps + unknownAnswers;
  const possible = input.targets.length + visible.length;

  const values: Record<ComponentKey, { value: number | null; detail: string }> = {
    pq: { value: pct(pqCount, webUp.length), detail: `${pqCount} of ${webUp.length} reachable websites` },
    tls13: { value: pct(tls13Count, webUp.length), detail: `${tls13Count} of ${webUp.length} reachable websites` },
    legacy: { value: pct(legacyOff, webUp.length), detail: `${legacyOff} of ${webUp.length} reachable websites` },
    email: {
      value: mailUp.length ? (100 * mailUp.reduce((s, t) => s + emailScore(t), 0)) / mailUp.length : null,
      detail: mailUp.length ? `${mailUp.length} reachable mail servers` : mail.length ? "No mail server could be reached" : "No mail servers found",
    },
    completeness: {
      value: possible ? 100 * (1 - gaps / possible) : null,
      detail: `${gaps} gap${gaps === 1 ? "" : "s"} out of ${possible} (${targetGaps} systems unreachable or not checked, ${unknownAnswers} questions unanswered or "I don't know")`,
    },
  };

  const totalWeight = components.reduce((s, c) => s + (values[c.key].value === null ? 0 : c.weight), 0);
  const comps: ComponentResult[] = components.map((c) => ({
    key: c.key,
    label: c.label,
    weight: c.weight,
    value: values[c.key].value === null ? null : round1(values[c.key].value!),
    effectiveWeight: values[c.key].value === null || totalWeight === 0 ? 0 : round1((100 * c.weight) / totalWeight),
    detail: values[c.key].detail,
  }));

  const u = urgencyOf(input.answers);
  const counts = {
    websites: web.length, websitesReachable: webUp.length, mail: mail.length, mailReachable: mailUp.length,
    gaps, unknownAnswers,
  };

  if (webUp.length === 0 && mailUp.length === 0) {
    return {
      score: null, band: null, base: null, urgency: u, components: comps, counts, version: WEIGHTS_VERSION,
      reason: input.targets.length
        ? "None of your systems could be reached, so there's nothing to score yet. We won't guess."
        : "Nothing has been scanned yet.",
    };
  }

  const base = components.reduce((s, c) => {
    const v = values[c.key].value;
    return v === null ? s : s + (v * c.weight) / totalWeight;
  }, 0);
  const score = Math.max(0, Math.min(100, Math.round(100 - (100 - base) * u.multiplier)));
  return {
    score,
    band: bands.find((b) => score >= b.min)!.label,
    reason: null,
    base: round1(base),
    urgency: u,
    components: comps,
    counts,
    version: WEIGHTS_VERSION,
  };
}

