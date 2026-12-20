// The client report, rendered to static HTML (via the safe html`` helper) for the editor preview and the PDF.
// Pure: reads only the frozen snapshot plus the consultant's text. Static print
// output, so no hover layer; identity is always carried by text labels, never color alone.

import { categoryLabels } from "@/config/questionnaire";
import { components as scoreParts } from "@/config/scoring";
import { site } from "@/config/site";
import { effortLabels, ownerLabels, priorityLabels } from "@/lib/assessment/roadmap";
import { html, type SafeHtml, trusted } from "@/lib/report/html";
import type { AssetRow, ReportSnapshot } from "@/lib/report/types";

export type ReportText = { title: string; execSummary: string; notes: string; status: "draft" | "published"; publishedAt: string | null };

const dateFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });
const fmt = (d: string | null) => (d ? dateFmt.format(new Date(d)) : "—");

// Status colors from the dataviz reference status palette; always paired with a text label.
const POSTURE = {
  pq_ready: { label: "PQ-ready", color: "#0ca30c", ink: "#ffffff" },
  tls13_no_pq: { label: "TLS 1.3 only", color: "#fab219", ink: "#0b0b0b" },
  legacy: { label: "Legacy", color: "#d03b3b", ink: "#ffffff" },
  unreachable: { label: "Unreachable", color: "#8a8984", ink: "#ffffff" },
  not_checked: { label: "Not checked", color: "#d6d5d0", ink: "#0b0b0b" },
} as const;
const POSTURE_ORDER = ["pq_ready", "tls13_no_pq", "legacy", "unreachable", "not_checked"] as const;

const CSS = `
:root { --ink:#0b0b0b; --ink-2:#52514e; --ink-3:#6b6a65; --rule:#e4e3df; --surface:#fcfcfb; --accent:#2a78d6; --track:#dcebfb; }
@page { size: Letter; margin: 0.85in 0.8in 0.9in;
  @bottom-left { content: string(org) " · Post-Quantum Readiness Report"; font: 8pt Inter, sans-serif; color: #6b6a65; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt Inter, sans-serif; color: #6b6a65; } }
@page :first { margin: 0; @bottom-left { content: none; } @bottom-right { content: none; } }
* { box-sizing: border-box; }
html { font-family: Inter, system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--ink); font-size: 10pt; line-height: 1.5; }
body { margin: 0; }
h1, h2, h3 { line-height: 1.2; margin: 0; font-weight: 600; }
h2 { font-size: 18pt; margin-bottom: 12pt; letter-spacing: -0.01em; }
h3 { font-size: 11pt; margin: 14pt 0 4pt; }
p { margin: 0 0 8pt; }
.muted { color: var(--ink-2); }
.small { font-size: 8.5pt; }
.section { break-before: page; }
.orgname { string-set: org content(); }
.cover { height: 11in; padding: 1in 0.9in; position: relative; background: #f4f3ef; }
.cover .brand { font-size: 10pt; color: var(--ink-2); letter-spacing: 0.04em; text-transform: uppercase; }
.cover h1 { font-size: 30pt; margin-top: 1.6in; letter-spacing: -0.02em; }
.cover .org { font-size: 20pt; margin-top: 10pt; }
.cover .date { color: var(--ink-2); margin-top: 6pt; }
.hero { display: flex; align-items: baseline; gap: 14pt; margin-top: 0.8in; }
.hero .n { font-size: 64pt; font-weight: 600; letter-spacing: -0.03em; line-height: 1; }
.hero .of { font-size: 18pt; color: var(--ink-2); }
.hero .band { font-size: 16pt; font-weight: 500; }
.cover .foot { position: absolute; left: 0.9in; right: 0.9in; bottom: 0.8in; font-size: 8.5pt; color: var(--ink-2); border-top: 1px solid #d6d5d0; padding-top: 8pt; }
.cover .facts { margin-top: 18pt; font-size: 11pt; color: var(--ink-2); }
.draft { position: fixed; top: 0.3in; right: 0.4in; font-size: 9pt; font-weight: 600; color: #d03b3b; border: 1px solid #d03b3b; padding: 2pt 6pt; border-radius: 4pt; }
.summary p { font-size: 11pt; white-space: pre-line; }
.notes { margin-top: 18pt; padding: 12pt 14pt; background: #f4f3ef; border-radius: 6pt; white-space: pre-line; }
.bars { margin: 10pt 0 6pt; }
.bar-row { display: grid; grid-template-columns: 2.2in 1fr 0.5in; gap: 8pt; align-items: center; margin-bottom: 7pt; }
.bar-track { height: 8pt; background: var(--track); border-radius: 4pt; }
.bar-fill { height: 8pt; background: var(--accent); border-radius: 4pt; }
.bar-val { text-align: right; font-variant-numeric: tabular-nums; }
.seg { display: flex; gap: 2px; height: 28px; margin: 10pt 0 6pt; }
.seg div { border-radius: 4px; font-size: 8.5pt; font-weight: 600; padding: 7px 6px 0; white-space: nowrap; overflow: hidden; }
.legend { display: flex; flex-wrap: wrap; gap: 4pt 14pt; font-size: 8.5pt; color: var(--ink-2); }
.key { display: inline-block; width: 8pt; height: 8pt; border-radius: 2pt; margin-right: 4pt; vertical-align: -0.5pt; }
table { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
th { text-align: left; font-weight: 600; color: var(--ink-2); border-bottom: 1px solid var(--ink-3); padding: 4pt 6pt 4pt 0; }
td { border-bottom: 1px solid var(--rule); padding: 5pt 6pt 5pt 0; vertical-align: top; }
tr { break-inside: avoid; }
.mono { font-family: "DejaVu Sans Mono", ui-monospace, monospace; font-size: 8pt; word-break: break-all; }
.item { break-inside: avoid; border-top: 1px solid var(--rule); padding: 9pt 0; display: grid; grid-template-columns: 18pt 1fr; }
.item .num { color: var(--ink-3); font-variant-numeric: tabular-nums; }
.tags { font-size: 8pt; color: var(--ink-2); margin-top: 3pt; }
.tag { display: inline-block; border: 1px solid var(--rule); border-radius: 8pt; padding: 0 6pt; margin-right: 4pt; }
.tag.fix_now { border-color: #d03b3b; color: #a32727; font-weight: 600; }
.chip { display: inline-block; border-radius: 8pt; padding: 0 6pt; font-weight: 600; font-size: 7.5pt; }
.vendor { break-inside: avoid; border-top: 1px solid var(--rule); padding: 10pt 0; }
.vendor pre { font-family: inherit; font-size: 8.5pt; white-space: pre-wrap; margin: 6pt 0 0; color: var(--ink-2); }
.tl { position: relative; margin: 14pt 0 18pt; height: 40pt; }
.tl .line { position: absolute; top: 14pt; left: 0; right: 0; height: 2px; background: var(--ink-3); }
.tl .tick { position: absolute; top: 9pt; width: 12px; height: 12px; margin-left: -6px; border-radius: 6px; background: var(--accent); border: 2px solid #fff; }
.tl .yr { position: absolute; top: 26pt; margin-left: -14pt; width: 28pt; text-align: center; font-size: 8.5pt; font-weight: 600; }
.ms { break-inside: avoid; display: grid; grid-template-columns: 0.7in 1fr; gap: 8pt; border-top: 1px solid var(--rule); padding: 8pt 0; }
.ms .when { font-weight: 600; }
.status-draft { color: #a32727; font-weight: 600; }
@media screen { body { background: #e9e8e4; padding: 24px 0; } .doc { max-width: 8.5in; margin: 0 auto; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.08); }
  .cover { height: auto; min-height: 9in; padding-bottom: 1.6in; } .section { padding: 0.8in; border-top: 8px solid #e9e8e4; } .draft { position: static; border: 0; border-radius: 0; background: #d03b3b; color: #fff; text-align: center; padding: 6px; } }
`;

export function reportHtml(s: ReportSnapshot, text: ReportText): string {
  const counts = POSTURE_ORDER.map((p) => ({ p, n: s.assets.filter((a) => a.posture === p).length })).filter((x) => x.n > 0);
  const total = s.assets.length || 1;
  const sc = s.score;
  const doc = html`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${text.title}: ${s.org.name}</title><style>${trusted(CSS)}</style></head>
<body><div class="doc">
${text.status === "draft" && html`<div class="draft">DRAFT, not yet published</div>`}

<section class="cover">
  <div class="brand">${site.name}</div>
  <h1>${text.title}</h1>
  <div class="org orgname">${s.org.name}</div>
  <div class="date">${text.publishedAt ? fmt(text.publishedAt) : `Prepared ${fmt(s.generatedAt)}`}</div>
  <div class="hero">${sc.score === null
    ? html`<span class="band">Readiness score: not enough data</span>`
    : html`<span class="n">${sc.score}</span><span class="of">/ 100 readiness score</span><span class="band">${sc.band}</span>`}</div>
  <div class="facts">${s.assets.length} systems checked · ${s.assets.filter((a) => a.posture === "pq_ready").length} already quantum-safe · ${s.roadmap.filter((r) => r.priority === "fix_now").length} actions marked "Fix now"</div>
  <div class="foot">Confidential: prepared for ${s.org.name}. ${site.disclaimer}</div>
</section>

<section class="section summary">
  <h2>Executive summary</h2>
  ${text.execSummary.split(/\n{2,}/).map((para) => html`<p>${para}</p>`)}
  ${text.notes.trim() && html`<div class="notes"><h3 style="margin-top:0">Notes from your consultant</h3>${text.notes}</div>`}
</section>

<section class="section">
  <h2>What is the quantum threat?</h2>
  <p>Almost everything your organization sends over the internet (email, website logins, records sent to vendors) is protected by encryption. That encryption relies on math problems that today's computers can't solve in any reasonable time.</p>
  <p>Quantum computers work differently. Experts expect that a large enough one will be able to solve those particular problems, which would unlock much of the encryption in use today. Nobody knows exactly when that will happen, but governments are already setting deadlines to move away from it.</p>
  <p>The urgent part is called <strong>"harvest now, decrypt later."</strong> Someone can record your encrypted traffic today, store it, and unlock it years from now. Anything that must stay private for a long time, such as student, patient, legal or financial records, is therefore already exposed if it travels over connections that aren't quantum-safe.</p>
  <p>The fix is a new kind of "quantum-safe" encryption, standardized by the U.S. National Institute of Standards and Technology in 2024. Browsers already support it. Much of the work is turning it on with your website host, email provider and software vendors, and this report tells you where.</p>
</section>

<section class="section">
  <h2>Your score explained</h2>
  ${sc.score === null ? html`<p>${sc.reason}</p>` : html`
    <p>Your score of <strong>${sc.score}</strong> combines five parts. Each bar shows how far along you are on that part; the number on the right is the percentage.</p>
    <div class="bars" role="img" aria-label="Score breakdown by part">
      ${sc.components.map((c) => html`<div class="bar-row">
        <div>${c.label}<div class="small muted">${c.value === null ? "not counted" : `weight ${Math.round(c.effectiveWeight)}%`} · ${c.detail}</div></div>
        <div class="bar-track">${c.value !== null && html`<div class="bar-fill" style="width:${Math.max(c.value, 1.5)}%"></div>`}</div>
        <div class="bar-val">${c.value === null ? "—" : `${Math.round(c.value)}%`}</div>
      </div>`)}
    </div>
    <p class="muted">Weighted together these give a base of ${sc.base}. ${sc.urgency.multiplier > 1
      ? `Urgency factor ×${sc.urgency.multiplier}. ${sc.urgency.reason} The factor makes each gap count more: 100 − (100 − ${sc.base}) × ${sc.urgency.multiplier} = ${sc.score}.`
      : `No urgency adjustment applies, so your score is ${sc.score}.`}</p>`}
  <h3>Your systems at a glance</h3>
  <div class="seg" role="img" aria-label="${counts.map((c) => `${POSTURE[c.p].label}: ${c.n}`).join(", ")}">
    ${counts.map((c) => html`<div style="width:${(100 * c.n) / total}%;background:${POSTURE[c.p].color};color:${POSTURE[c.p].ink}">${(100 * c.n) / total >= 12 ? `${Math.round((100 * c.n) / total)}%` : ""}</div>`)}
  </div>
  <div class="legend">${counts.map((c) => html`<span><span class="key" style="background:${POSTURE[c.p].color}"></span>${POSTURE[c.p].label}: ${c.n}</span>`)}</div>
  <p class="small muted" style="margin-top:10px">How every number is calculated: the ${scoreParts.length} parts, weights and rules are published on ${site.name}'s "How we score" page and in the appendix.</p>
</section>

<section class="section">
  <h2>Your prioritized roadmap</h2>
  <p class="muted">In order. "Who" says who needs to act; technical details for IT staff are in the appendix.</p>
  ${s.roadmap.length === 0 ? html`<p>No actions needed right now.</p>` : s.roadmap.map((r, i) => html`<div class="item">
    <div class="num">${i + 1}.</div>
    <div><strong>${r.title}</strong><div class="muted">${r.why}</div>
      <div class="tags"><span class="tag ${r.priority}">${priorityLabels[r.priority]}</span><span class="tag">Who: ${ownerLabels[r.owner]}</span><span class="tag">Effort: ${effortLabels[r.effort]}</span></div>
    </div></div>`)}
</section>

<section class="section">
  <h2>What we checked</h2>
  ${assetTable(s.assets)}
</section>

<section class="section">
  <h2>Questions for your vendors</h2>
  ${s.vendors.length === 0 ? html`<p class="muted">No vendors were listed in the questionnaire.</p>` : html`
    <p class="muted">Send each of these to your contact at the company. The same emails are in your portal with a copy button.</p>
    ${s.vendors.map((v) => html`<div class="vendor"><strong>${v.name}</strong> <span class="muted small">${v.category ? categoryLabels[v.category] ?? v.category : "Software"}</span>
      <div class="small">Subject: ${v.subject}</div><pre>${v.body}</pre></div>`)}`}
</section>

<section class="section">
  <h2>The timeline you're working to</h2>
  ${timeline(s)}
  ${s.timeline.map((m) => html`<div class="ms"><div class="when">${m.date.length === 4 ? m.date : fmtMonth(m.date)}</div>
    <div><strong>${m.title}</strong>${m.status === "draft" && html`<span class="status-draft"> (draft guidance)</span>`}
      <div>${m.body}</div>
      <div class="small muted">Applies to: ${m.appliesTo}. Source: ${m.source.label} (${m.source.url}). Last verified ${fmt(m.lastVerified)}.</div>
    </div></div>`)}
</section>

<section class="section">
  <h2>Appendix: technical evidence and method</h2>
  <h3>How we checked</h3>
  <p class="small">Passive checks only: we connected to each system the way a browser or mail server does and recorded what it offered. No logins, no vulnerability testing. Websites were checked on port 443; email servers on port 25 with STARTTLS. Quantum-safe support means the server accepted a hybrid ML-KEM key exchange (X25519MLKEM768, SecP256r1MLKEM768 or SecP384r1MLKEM1024) when offered on its own. Checks ran ${fmt(s.scan.firstCheckedAt)}${s.scan.lastCheckedAt && s.scan.lastCheckedAt.slice(0, 10) !== s.scan.firstCheckedAt?.slice(0, 10) ? ` to ${fmt(s.scan.lastCheckedAt)}` : ""} using scanner ${s.scan.scannerVersions.join(", ") || "—"} with ${s.scan.opensslVersions.join(", ") || "—"}. Raw handshake output for every result is kept and available on request.</p>
  <h3>Technical detail by system</h3>
  <table><thead><tr><th>System</th><th>TLS 1.0 / 1.1 / 1.2 / 1.3</th><th>Quantum-safe groups</th><th>Certificate</th><th>Notes</th></tr></thead><tbody>
  ${s.assets.map((a) => html`<tr>
    <td class="mono">${a.hostname}:${a.port}</td>
    <td class="mono">${["TLSv1.0", "TLSv1.1", "TLSv1.2", "TLSv1.3"].map((v) => yn(a.tech.tls[v])).join(" / ")}</td>
    <td class="mono">${a.tech.pqGroups.join(", ") || "none"}${a.tech.negotiatedGroup ? ` (browser-style: ${a.tech.negotiatedGroup})` : ""}</td>
    <td class="small">${a.tech.cert ? `${a.tech.cert.keyType}${a.tech.cert.keySize ? `-${a.tech.cert.keySize}` : ""}, expires ${fmt(a.tech.cert.expires)}${a.tech.cert.trusted === false ? ", NOT trusted" : ""}${a.tech.cert.hostnameMatch === false ? ", wrong name" : ""}` : "—"}</td>
    <td class="small">${[a.tech.note, a.tech.hsts ? "HSTS on" : a.kind === "Website" && a.checkedAt ? "no HSTS" : null, a.tech.weakCiphers ? `${a.tech.weakCiphers} insecure cipher suites` : null].filter(Boolean).join("; ") || "—"}</td>
  </tr>`)}
  </tbody></table>
  <h3>Roadmap: technical notes for IT staff</h3>
  ${s.roadmap.map((r, i) => html`<div class="small" style="break-inside:avoid;margin-bottom:8px"><strong>${i + 1}. ${r.title}</strong><div class="mono" style="white-space:pre-wrap;word-break:normal">${r.technical_detail}</div></div>`)}
  <h3>Disclaimer</h3>
  <p class="small">${site.disclaimer} Results reflect what was publicly observable at the time of each check and can change at any time. This report is not legal advice or a certification of compliance with any regulation.</p>
</section>
</div></body></html>`;
  return doc.value;
}

function assetTable(assets: AssetRow[]): SafeHtml {
  return html`<table><thead><tr><th>Name</th><th>Type</th><th>Provider</th><th>Status</th><th>Checked</th></tr></thead><tbody>
  ${assets.map((a) => html`<tr><td class="mono">${a.hostname}</td><td>${a.kind}</td><td>${a.provider ?? "—"}</td>
    <td><span class="chip" style="background:${POSTURE[a.posture].color};color:${POSTURE[a.posture].ink}">${POSTURE[a.posture].label}</span></td>
    <td>${fmt(a.checkedAt)}</td></tr>`)}
  </tbody></table>`;
}

function timeline(s: ReportSnapshot): SafeHtml {
  const years = [...new Set(s.timeline.map((m) => m.year))].sort();
  if (!years.length) return html``;
  const now = new Date(s.generatedAt).getUTCFullYear();
  const lo = Math.min(years[0], now) - 1;
  const hi = Math.max(years.at(-1)!, now) + 1;
  const x = (y: number) => `${(100 * (y - lo)) / (hi - lo)}%`;
  return html`<div class="tl" role="img" aria-label="Milestones in ${years.join(", ")}; today is ${now}">
    <div class="line"></div>
    ${years.map((y) => html`<span class="tick" style="left:${x(y)}"></span><span class="yr" style="left:${x(y)}">${y}</span>`)}
    <span class="yr" style="left:${x(now)};top:0;color:#52514e;font-weight:400">today</span>
  </div>`;
}

const yn = (v: boolean | null | undefined) => (v === true ? "yes" : v === false ? "no" : "?");
const fmtMonth = (iso: string) => new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}-01T00:00:00Z`));
