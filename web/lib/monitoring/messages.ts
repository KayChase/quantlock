// Plain-English alert and digest emails. Pure (no I/O) so the wording is testable.
import { site } from "@/config/site";
import { escapeHtml } from "@/lib/report/html";

export type AlertRow = {
  id: string;
  kind: "became_pq_ready" | "regressed" | "cert_expiring" | "new_subdomain" | "unreachable";
  severity: string;
  payload: Record<string, unknown>;
  created_at: string;
};

export function alertSentence(a: AlertRow): string {
  const p = a.payload;
  const host = String(p.hostname ?? "a system");
  switch (a.kind) {
    case "became_pq_ready":
      return `Good news: ${host} now uses quantum-safe encryption.`;
    case "regressed": {
      // Different technical reasons can mean the same thing to a reader; say each once.
      const reasons = Array.isArray(p.reasons) ? [...new Set((p.reasons as string[]).map(plainReason))] : [];
      return `${host} became less secure${reasons.length ? `: ${reasons.join("; ")}` : ""}.`;
    }
    case "cert_expiring":
      return `The security certificate for ${host} expires in ${p.days_left} day${p.days_left === 1 ? "" : "s"}. If it isn't renewed, visitors will see a warning.`;
    case "unreachable":
      return `We couldn't reach ${host} in the latest check. If it's been retired, let us know; otherwise something may be down.`;
    case "new_subdomain": {
      const names = Array.isArray(p.names) ? (p.names as string[]) : [];
      const shown = names.slice(0, 5).join(", ");
      return `${p.count ?? names.length} new address${names.length === 1 ? "" : "es"} under ${String(p.root)} appeared in public certificate records (${shown}${names.length > 5 ? ", …" : ""}). We'll review whether to add them to your monitoring.`;
    }
  }
}

// Reasons come from the scanner in technical form; say them plainly.
function plainReason(r: string): string {
  return r
    .replace(/posture went from pq_ready to (\w+)/, "quantum-safe encryption was turned off")
    .replace(/posture went from tls13_no_pq to legacy/, "it stopped supporting the current security standard")
    .replace("quantum-safe key exchange is no longer offered", "quantum-safe encryption was turned off")
    .replace("TLS 1.3 is no longer offered", "the current security standard (TLS 1.3) was turned off")
    .replace("TLS 1.0/1.1 was turned back on", "old, weak encryption versions were turned back on");
}

const ORDER = ["regressed", "cert_expiring", "unreachable", "new_subdomain", "became_pq_ready"];

export type Mail = { subject: string; text: string; html: string };

export function alertEmail(orgName: string, alerts: AlertRow[], portalUrl: string): Mail {
  const sorted = [...alerts].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const bad = sorted.filter((a) => a.kind !== "became_pq_ready").length;
  const subject = bad
    ? `${bad} change${bad === 1 ? "" : "s"} to review: ${orgName}`
    : `Good news from your latest check: ${orgName}`;
  const lines = sorted.map((a) => `• ${alertSentence(a)}`);
  const text = `Here's what changed in the latest check of ${orgName}'s systems:\n\n${lines.join("\n")}\n\n` +
    `See details and your updated roadmap:\n${portalUrl}\n\n${site.name}\n` +
    `You're receiving this because you're on ${orgName}'s team. Change how often we email you in Settings.`;
  const html = `<p>Here's what changed in the latest check of <strong>${escapeHtml(orgName)}</strong>'s systems:</p>
<ul>${sorted.map((a) => `<li>${escapeHtml(alertSentence(a))}</li>`).join("")}</ul>
<p><a href="${escapeHtml(portalUrl)}">See details and your updated roadmap</a></p>
<p style="color:#666;font-size:12px">${escapeHtml(site.name)} · You're receiving this because you're on ${escapeHtml(orgName)}'s team. Change how often we email you in Settings.</p>`;
  return { subject, text, html };
}

export type DigestData = {
  orgName: string;
  period: "weekly" | "monthly";
  scoreNow: number | null;
  scoreBefore: number | null;
  alerts: AlertRow[];
  openActions: number;
  doneSince: number;
  topAction: string | null;
};

export function digestEmail(d: DigestData, portalUrl: string): Mail {
  const change = d.scoreNow !== null && d.scoreBefore !== null ? d.scoreNow - d.scoreBefore : null;
  const scoreLine = d.scoreNow === null
    ? "We don't have enough data for a readiness score yet."
    : change === null || change === 0
      ? `Your readiness score is ${d.scoreNow} out of 100${change === 0 ? ", unchanged" : ""}.`
      : `Your readiness score is ${d.scoreNow} out of 100, ${change > 0 ? "up" : "down"} ${Math.abs(change)} since your last summary.`;
  const parts = [
    scoreLine,
    d.alerts.length ? `Changes we noticed:\n${d.alerts.map((a) => `• ${alertSentence(a)}`).join("\n")}` : "No changes to your systems since the last summary.",
    `Roadmap: ${d.openActions} open action${d.openActions === 1 ? "" : "s"}${d.doneSince ? `, ${d.doneSince} completed since last time` : ""}.`,
    d.topAction ? `Next up: ${d.topAction}` : "",
  ].filter(Boolean);
  const subject = `Your ${d.period} readiness summary: ${d.orgName}`;
  const text = `${parts.join("\n\n")}\n\nOpen your dashboard:\n${portalUrl}\n\n${site.name}\nChange how often we email you in Settings.`;
  const html = parts.map((p) => {
    const [first, ...rest] = p.split("\n");
    return rest.length
      ? `<p>${escapeHtml(first)}</p><ul>${rest.map((r) => `<li>${escapeHtml(r.replace(/^• /, ""))}</li>`).join("")}</ul>`
      : `<p>${escapeHtml(p)}</p>`;
  }).join("") + `<p><a href="${escapeHtml(portalUrl)}">Open your dashboard</a></p><p style="color:#666;font-size:12px">${escapeHtml(site.name)} · Change how often we email you in Settings.</p>`;
  return { subject, text, html };
}

export function digestDue(pref: { digest: string; last_digest_at: string | null }, now: Date, memberSince: string): boolean {
  if (pref.digest === "off") return false;
  const days = pref.digest === "monthly" ? 30 : 7;
  const since = new Date(pref.last_digest_at ?? memberSince).getTime();
  return now.getTime() - since >= days * 86_400_000;
}
