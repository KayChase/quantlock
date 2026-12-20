import { postureMeta } from "@/components/assets/posture-chip";
import { priorityLabels } from "@/lib/assessment/roadmap";
import type { ReportSnapshot } from "@/lib/report/types";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * First draft of the executive summary. Zero jargon: written for a school board or a
 * practice owner. The consultant edits it before publishing.
 */
export function draftExecutiveSummary(s: ReportSnapshot): string {
  const { score, assets, roadmap } = s;
  const web = assets.filter((a) => a.kind === "Website");
  const mail = assets.filter((a) => a.kind === "Email server");
  const safe = assets.filter((a) => a.posture === "pq_ready").length;
  const paras: string[] = [];

  paras.push(
    score.score === null
      ? `We could not reach enough of ${s.org.name}'s systems to give a readiness score. That is itself the first thing to fix.`
      : `${s.org.name} scores ${score.score} out of 100 for readiness against future quantum computers ("${score.band}"). We checked ${plural(web.length, "website")} and ${plural(mail.length, "email server")}; ${safe} of ${assets.length} already use quantum-safe encryption.`,
  );

  if (s.sensitive.years === "gt10" || s.sensitive.years === null && s.sensitive.data.length && !s.sensitive.data.includes("none")) {
    paras.push(
      "Because some of the records you hold must stay private for many years, information recorded today could still be harmful when quantum computers arrive. That makes the items marked \"Fix now\" genuinely urgent.",
    );
  }

  const top = roadmap[0];
  if (top) paras.push(`Your biggest risk right now: ${lowerFirst(top.title)}. ${top.why}`);

  const first3 = roadmap.slice(0, 3);
  if (first3.length) {
    paras.push(
      "The three things to do first:\n" +
        first3.map((r, i) => `${i + 1}. ${r.title} (${priorityLabels[r.priority]}).`).join("\n"),
    );
  }

  const unknown = assets.filter((a) => a.posture === "unreachable" || a.posture === "not_checked").length;
  if (unknown) {
    paras.push(`${plural(unknown, "system")} could not be checked (${postureMeta.unreachable.label.toLowerCase()} or not yet scanned). We count these as gaps, not passes.`);
  }
  return paras.join("\n\n");
}

const lowerFirst = (t: string) => (/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);
