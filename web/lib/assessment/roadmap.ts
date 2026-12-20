// Turn scan results + questionnaire answers into a short, ordered action list.
// Items are grouped by problem and by who has to act, so a client sees
// "Ask Cloudflare to … (6 sites)" rather than six near-identical rows.

import type { Answers } from "@/config/questionnaire";
import { providerGuidance } from "@/config/providers";
import { visibleQuestions } from "@/lib/assessment/questionnaire";
import { reachOf, urgencyOf } from "@/lib/assessment/score";
import type { AssessmentInput, TargetInput } from "@/lib/assessment/types";

export type Priority = "fix_now" | "plan_this_year" | "ask_vendor" | "monitor";
export type Owner = "you" | "it_company" | "hosting_provider" | "software_vendor";
export type Effort = "easy_toggle" | "moderate" | "project";

export type RoadmapDraft = {
  rule_key: string;
  title: string;
  why: string;
  owner: Owner;
  ownerName: string | null;
  effort: Effort;
  priority: Priority;
  technical_detail: string;
  affected: string[];
};

export const priorityOrder: Priority[] = ["fix_now", "plan_this_year", "ask_vendor", "monitor"];
export const priorityLabels: Record<Priority, string> = {
  fix_now: "Fix now", plan_this_year: "Plan this year", ask_vendor: "Ask your vendor", monitor: "Monitor",
};
export const ownerLabels: Record<Owner, string> = {
  you: "You", it_company: "Your IT company", hosting_provider: "Your hosting provider", software_vendor: "Your software vendor",
};
export const effortLabels: Record<Effort, string> = { easy_toggle: "Easy toggle", moderate: "Moderate", project: "Project" };
const effortOrder: Effort[] = ["easy_toggle", "moderate", "project"];

type Responsible = { owner: Owner; name: string | null; key: string };

/** Who controls TLS for this website: a managed platform (proven by headers/CNAME), else IT or you. */
function responsibleFor(t: TargetInput, answers: Answers): Responsible {
  const h = t.result?.hosting;
  const managed = h?.provider && h.signals.some((s) => s.provider === h.provider && s.source !== "ptr");
  if (managed) return { owner: "hosting_provider", name: h!.provider, key: `host:${h!.provider}` };
  const it = answers.it_support?.value;
  if (it === "outside" || it === "both") {
    const name = typeof answers.it_company?.value === "string" ? answers.it_company.value : null;
    return { owner: "it_company", name, key: "it" };
  }
  return { owner: "you", name: null, key: "self" };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const v13 = (t: TargetInput) => t.result?.tls_versions.results.find((v) => v.version === "TLSv1.3")?.supported;

function groupBy<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const i of items) m.set(key(i), [...(m.get(key(i)) ?? []), i]);
  return m;
}

const SELF_PQ_HOWTO = [
  "Hybrid ML-KEM key exchange needs TLS 1.3 and a TLS library that implements it:",
  "• nginx/Apache on OpenSSL 3.5+: nginx `ssl_ecdh_curve X25519MLKEM768:X25519:prime256v1;` / Apache `SSLOpenSSLConfCmd Groups X25519MLKEM768:X25519:prime256v1`.",
  "• Go 1.24+ servers (incl. Caddy) offer X25519MLKEM768 by default.",
  "• Windows/IIS, appliances and load balancers: ask the vendor which release adds ML-KEM hybrid key exchange.",
  "Keep X25519 in the list so older browsers still connect. Verify by rescanning.",
].join("\n");

export function generateRoadmap(input: AssessmentInput): RoadmapDraft[] {
  const { targets, answers } = input;
  const items: RoadmapDraft[] = [];
  const long = urgencyOf(answers).multiplier >= 1.3;
  const web = targets.filter((t) => t.protocol === "https" && reachOf(t) === "reachable");
  const mail = targets.filter((t) => t.protocol === "smtp" && reachOf(t) === "reachable");
  const urgentWhy = long ? " Because your records must stay private for many years, this matters now, not later." : "";

  // 1. Broken certificates: visitors already see warnings.
  const badCert = web.filter((t) => t.result!.certificate.trusted === false || t.result!.certificate.hostname_match === false);
  for (const [key, ts] of groupBy(badCert, (t) => responsibleFor(t, answers).key)) {
    const r = responsibleFor(ts[0], answers);
    items.push({
      rule_key: `cert_invalid:${key}`, priority: "fix_now", effort: "moderate", owner: r.owner, ownerName: r.name,
      title: `Fix the security certificate on ${plural(ts.length, "website")}`,
      why: "Browsers show visitors a security warning on these sites, which teaches people to click through warnings.",
      technical_detail: ts.map((t) => `${t.hostname}: ${t.result!.certificate.verify_message ?? "hostname mismatch"}`).join("\n"),
      affected: ts.map((t) => t.hostname),
    });
  }

  // 2. Certificates about to expire.
  const expiring = web.filter((t) => t.result!.certificate.trusted !== false && (t.result!.certificate.leaf?.days_until_expiry ?? 999) < 30);
  if (expiring.length) {
    items.push({
      rule_key: "cert_expiring", priority: "fix_now", effort: "easy_toggle", owner: "you", ownerName: null,
      title: `Renew ${plural(expiring.length, "certificate")} expiring within 30 days`,
      why: "When a certificate expires, the site stops working for visitors until it's replaced.",
      technical_detail: expiring.map((t) => `${t.hostname}: ${t.result!.certificate.leaf!.days_until_expiry} days left (${t.result!.certificate.leaf!.not_after})`).join("\n") +
        "\nUse automatic renewal (ACME/Let's Encrypt, or your host's managed certificates) so this can't recur.",
      affected: expiring.map((t) => t.hostname),
    });
  }

  // 3. Mail servers accepting no encryption at all.
  const plainMail = mail.filter((t) => t.result!.status === "no_tls");
  if (plainMail.length) {
    items.push({
      rule_key: "mail_no_tls", priority: "fix_now", effort: "moderate", owner: "it_company", ownerName: null,
      title: "Turn on encryption for incoming email",
      why: "Email sent to you travels unencrypted, so anyone along the way can read it.",
      technical_detail: `Enable STARTTLS on: ${plainMail.map((t) => t.hostname).join(", ")}.`,
      affected: plainMail.map((t) => t.hostname),
    });
  }

  // 4. Websites without TLS 1.3 (a prerequisite for quantum-safe key exchange).
  const no13 = web.filter((t) => t.result!.status === "ok" && v13(t) === false);
  for (const [key, ts] of groupBy(no13, (t) => responsibleFor(t, answers).key)) {
    const r = responsibleFor(ts[0], answers);
    items.push({
      rule_key: `tls13_missing:${key}`, priority: long ? "fix_now" : "plan_this_year", effort: "moderate", owner: r.owner, ownerName: r.name,
      title: r.owner === "hosting_provider"
        ? `Ask ${r.name} to turn on TLS 1.3 for ${plural(ts.length, "site")}`
        : `Upgrade ${plural(ts.length, "website")} to the current security standard (TLS 1.3)`,
      why: "Quantum-safe encryption only works on TLS 1.3. These sites need it first." + urgentWhy,
      technical_detail: `Sites: ${ts.map((t) => t.hostname).join(", ")}.\nEnable TLSv1.3 (OpenSSL 1.1.1+): nginx \`ssl_protocols TLSv1.2 TLSv1.3;\`, Apache \`SSLProtocol -all +TLSv1.2 +TLSv1.3\`. Then add hybrid ML-KEM (see the quantum-safe item).`,
      affected: ts.map((t) => t.hostname),
    });
  }

  // 5. TLS 1.3 but no quantum-safe key exchange: the main item for most clients.
  const pqOff = web.filter((t) => v13(t) === true && t.result!.pq.supported !== true);
  for (const [key, ts] of groupBy(pqOff, (t) => responsibleFor(t, answers).key)) {
    const r = responsibleFor(ts[0], answers);
    const guidance = r.owner === "hosting_provider" && r.name ? providerGuidance[r.name] : undefined;
    const single = ts.length === 1;
    items.push({
      rule_key: `pq_off:${key}`, priority: long ? "fix_now" : "plan_this_year",
      effort: guidance ? "easy_toggle" : r.owner === "hosting_provider" ? "easy_toggle" : "moderate",
      owner: r.owner, ownerName: r.name,
      title: r.owner === "hosting_provider"
        ? `Ask ${r.name} to turn on quantum-safe encryption for ${single ? ts[0].hostname : plural(ts.length, "site")}`
        : single ? `Turn on quantum-safe encryption on ${ts[0].hostname}` : `Turn on quantum-safe encryption on ${plural(ts.length, "website")}`,
      why: "Someone recording traffic to these sites today could decrypt it once quantum computers are powerful enough (\"harvest now, decrypt later\")." + urgentWhy,
      technical_detail: `Sites: ${ts.map((t) => t.hostname).join(", ")}.\n` +
        (guidance ? `${guidance.advice}${guidance.source ? `\nSource: ${guidance.source} (checked ${guidance.lastVerified})` : ""}`
          : r.owner === "hosting_provider" ? `Ask ${r.name} whether they support hybrid ML-KEM (X25519MLKEM768) for TLS 1.3 and how to enable it.\n${SELF_PQ_HOWTO}`
          : SELF_PQ_HOWTO),
      affected: ts.map((t) => t.hostname),
    });
  }

  // 6. Old TLS versions still on.
  const legacy = web.filter((t) => t.result!.tls_versions.legacy_enabled === true);
  for (const [key, ts] of groupBy(legacy, (t) => responsibleFor(t, answers).key)) {
    const r = responsibleFor(ts[0], answers);
    items.push({
      rule_key: `legacy_tls:${key}`, priority: "plan_this_year", effort: "easy_toggle", owner: r.owner, ownerName: r.name,
      title: r.owner === "hosting_provider" ? `Ask ${r.name} to turn off TLS 1.0 and 1.1 for ${plural(ts.length, "site")}` : `Turn off TLS 1.0 and 1.1 on ${plural(ts.length, "website")}`,
      why: "These outdated versions have known weaknesses. Every current browser supports newer ones, so turning them off rarely breaks anything.",
      technical_detail: `Sites: ${ts.map((t) => t.hostname).join(", ")}.\nnginx \`ssl_protocols TLSv1.2 TLSv1.3;\` · Apache \`SSLProtocol -all +TLSv1.2 +TLSv1.3\` · Cloudflare: SSL/TLS → Edge Certificates → Minimum TLS Version = 1.2.`,
      affected: ts.map((t) => t.hostname),
    });
  }

  // 7. Mail servers without quantum-safe key exchange, grouped by email provider.
  const mailPqOff = mail.filter((t) => t.result!.status === "ok" && t.result!.pq.supported !== true);
  for (const [prov, ts] of groupBy(mailPqOff, (t) => t.provider ?? "")) {
    items.push({
      rule_key: `mail_pq_off:${prov || "self"}`,
      priority: prov ? "ask_vendor" : "plan_this_year",
      effort: prov ? "easy_toggle" : "moderate",
      owner: prov ? "software_vendor" : "it_company",
      ownerName: prov || null,
      title: prov ? `Ask ${prov} when your email will be quantum-safe` : "Turn on quantum-safe encryption for your mail server",
      why: "Email between organizations can be recorded in transit and decrypted later by a quantum computer.",
      technical_detail: `Mail servers: ${ts.map((t) => t.hostname).join(", ")}.\nSMTP uses STARTTLS; hybrid ML-KEM needs TLS 1.3 and an ML-KEM-capable TLS library on the server.`,
      affected: ts.map((t) => t.hostname),
    });
  }

  // 8. Unreachable systems: might be retired, might be broken.
  const down = targets.filter((t) => reachOf(t) === "unreachable");
  if (down.length) {
    items.push({
      rule_key: "unreachable", priority: "monitor", effort: "easy_toggle", owner: "you", ownerName: null,
      title: `Check whether ${plural(down.length, "address", "addresses")} we couldn't reach are still in use`,
      why: "If they're retired, remove them from DNS so nobody can take them over. If they should work, something's wrong.",
      technical_detail: down.map((t) => `${t.hostname}:${t.port} (${t.result?.status_detail ?? "no response"})`).join("\n"),
      affected: down.map((t) => t.hostname),
    });
  }

  // 9. Systems we couldn't assess (blocked, scanner error, never scanned).
  const unchecked = targets.filter((t) => reachOf(t) === "not_checked");
  if (unchecked.length) {
    items.push({
      rule_key: "not_checked", priority: "monitor", effort: "easy_toggle", owner: "you", ownerName: null,
      title: `${plural(unchecked.length, "system")} not checked yet`,
      why: "We don't have results for these yet, so they count as gaps in your score until they're checked.",
      technical_detail: unchecked.map((t) => `${t.hostname}:${t.port} (${t.result?.status_detail ?? "not scanned yet"})`).join("\n"),
      affected: unchecked.map((t) => t.hostname),
    });
  }

  // 10. Certificates themselves: a longer-term migration everyone faces.
  const qvCerts = web.filter((t) => t.result!.certificate.leaf?.quantum_vulnerable);
  if (qvCerts.length) {
    items.push({
      rule_key: "cert_signatures", priority: "monitor", effort: "project", owner: "hosting_provider", ownerName: null,
      title: "Plan for quantum-safe certificates",
      why: "Today's certificates use signatures a future quantum computer could forge. Browsers don't accept quantum-safe (ML-DSA) certificates yet, so there's nothing to switch on today. Ask your certificate provider about their timeline.",
      technical_detail: `${plural(qvCerts.length, "certificate")} use classical keys (${[...new Set(qvCerts.map((t) => t.result!.certificate.leaf!.key_type))].join(", ")}).`,
      affected: qvCerts.map((t) => t.hostname),
    });
  }

  // 11. VPN: invisible to scanning, often the most sensitive connection.
  if (answers.vpn?.value === "yes") {
    const product = typeof answers.vpn_product?.value === "string" ? answers.vpn_product.value : null;
    items.push({
      rule_key: "vpn", priority: long ? "plan_this_year" : "ask_vendor", effort: "moderate", owner: "software_vendor", ownerName: product,
      title: `Ask ${product ?? "your VPN provider"} about quantum-safe connections`,
      why: "Staff working from home send everything through the VPN. We can't see it from outside, so ask the vendor directly.",
      technical_detail: "Ask whether the VPN supports hybrid ML-KEM key exchange (e.g. IKEv2 with RFC 9370 additional key exchanges, or TLS 1.3 hybrid groups) and which version adds it.",
      affected: [],
    });
  }

  // 12. Vendors: send the questions.
  const unknownKeys = visibleQuestions(answers).filter((q) => !answers[q.key] || answers[q.key]!.unknown);
  if (unknownKeys.length) {
    const it = answers.it_support?.value;
    const hasIt = it === "outside" || it === "both";
    items.push({
      rule_key: "open_questions", priority: "ask_vendor", effort: "easy_toggle",
      owner: hasIt ? "it_company" : "you", ownerName: hasIt && typeof answers.it_company?.value === "string" ? answers.it_company.value : null,
      title: `Find out ${plural(unknownKeys.length, "thing")} we couldn't answer`,
      why: "Each unanswered question is a gap in your score and might hide a risk. Your IT provider can usually answer them in one email.",
      technical_detail: unknownKeys.map((q) => `• ${q.label}`).join("\n"),
      affected: [],
    });
  }

  return items.sort((a, b) =>
    priorityOrder.indexOf(a.priority) - priorityOrder.indexOf(b.priority) ||
    effortOrder.indexOf(a.effort) - effortOrder.indexOf(b.effort) ||
    b.affected.length - a.affected.length ||
    a.rule_key.localeCompare(b.rule_key));
}

// ---------------------------------------------------------------- persistence merge (pure)

export type Status = "not_started" | "in_progress" | "done";
export type StoredItem = { id: string; rule_key: string; status: Status; active: boolean; affected: string[] };
type Row = Omit<RoadmapDraft, "ownerName"> & { sort_order: number; active: true; resolved_at: null };
export type MergePlan = {
  /** New items (status from a regrouped predecessor, else not_started) and fixed items that came back. */
  inserts: (Row & { status: Status })[];
  /** Items that still apply: wording refreshed, the client's status left alone. */
  updates: Row[];
  /** Ids no longer triggered at all: confirmed fixed by scan or answers. */
  resolve: string[];
  /** Ids replaced by a regrouped item (e.g. the owner changed). NOT a fix: never shown as done. */
  supersede: string[];
};

const kind = (ruleKey: string) => ruleKey.split(":")[0];

/**
 * Keep the client's status on items that still apply; reset it if a fixed item comes back.
 *
 * Items are grouped by who must act, so the same problem can move to a new rule_key
 * (e.g. "pq_off:self" -> "pq_off:it" once the client names their IT company). That's a
 * regroup, not a fix: we must never tell a client something is "confirmed fixed" when it
 * isn't. An item is resolved only if no new item of the same kind covers any of its hosts.
 *
 * Inserts and updates are separate lists on purpose: a single bulk upsert mixing rows
 * with and without `status` would write NULL into the rows that leave it out.
 */
export function planMerge(existing: StoredItem[], drafts: RoadmapDraft[]): MergePlan {
  const byKey = new Map(existing.map((e) => [e.rule_key, e]));
  const draftKeys = new Set(drafts.map((d) => d.rule_key));
  const plan: MergePlan = { inserts: [], updates: [], resolve: [], supersede: [] };
  const gone = existing.filter((e) => e.active && !draftKeys.has(e.rule_key));
  const rank: Record<Status, number> = { not_started: 0, in_progress: 1, done: 2 };

  drafts.forEach(({ ownerName, ...d }, i) => {
    void ownerName; // display-only; the title already names the owner
    const row: Row = { ...d, sort_order: i, active: true, resolved_at: null };
    const prev = byKey.get(d.rule_key);
    if (prev && prev.active) return plan.updates.push(row);
    // Inherit progress from regrouped predecessors covering the same hosts.
    const inherited = gone
      .filter((g) => kind(g.rule_key) === kind(d.rule_key) && g.affected.some((h) => d.affected.includes(h)))
      .reduce<Status>((best, g) => (rank[g.status] > rank[best] ? g.status : best), "not_started");
    plan.inserts.push({ ...row, status: prev ? "not_started" : inherited });
  });

  for (const g of gone) {
    const regrouped = drafts.some((d) => kind(d.rule_key) === kind(g.rule_key) && d.affected.some((h) => g.affected.includes(h)));
    (regrouped ? plan.supersede : plan.resolve).push(g.id);
  }
  return plan;
}
