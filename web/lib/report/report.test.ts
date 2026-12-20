import { describe, expect, it } from "vitest";
import { milestones } from "@/config/regulatory-timeline";
import { makeSnapshot } from "./fixtures";
import { renderReportHtml } from "./render";
import { escapeHtml, html, trusted } from "./html";
import { draftExecutiveSummary } from "./summary";

const text = (over: Partial<Parameters<typeof renderReportHtml>[1]> = {}) => ({
  title: "Post-Quantum Readiness Report", execSummary: "Summary.", notes: "", status: "draft" as const, publishedAt: null, ...over,
});

describe("draftExecutiveSummary", () => {
  it("states the score, coverage, biggest risk and three first steps", () => {
    const s = makeSnapshot();
    const t = draftExecutiveSummary(s);
    expect(t).toContain(`scores ${s.score.score} out of 100`);
    expect(t).toMatch(/Your biggest risk right now:/);
    expect(t).toMatch(/The three things to do first:\n1\. .+\n2\. .+\n3\. /);
    expect(t).toMatch(/could not be checked/);
  });

  it("explains urgency when records must stay private for 10+ years", () => {
    expect(draftExecutiveSummary(makeSnapshot({ longRetention: true }))).toMatch(/private for many years/);
    expect(draftExecutiveSummary(makeSnapshot())).not.toMatch(/private for many years/);
  });

  it("is honest when nothing could be scored", () => {
    expect(draftExecutiveSummary(makeSnapshot({ unreachable: true }))).toMatch(/could not reach enough/);
  });

  it("uses no deep jargon (action titles may name what IT must change, e.g. TLS 1.0)", () => {
    expect(draftExecutiveSummary(makeSnapshot({ longRetention: true }))).not.toMatch(/ML-KEM|X25519|cipher|handshake|STARTTLS/i);
  });
});

describe("renderReportHtml", () => {
  it("has the spec's sections in order", () => {
    const html = renderReportHtml(makeSnapshot(), text({ notes: "Call me." }));
    const order = ["Executive summary", "Notes from your consultant", "What is the quantum threat?", "Your score explained",
      "Your prioritized roadmap", "What we checked", "Questions for your vendors", "The timeline you're working to",
      "Appendix: technical evidence and method", "Disclaimer"];
    const positions = order.map((h) => html.indexOf(h));
    expect(positions.every((p) => p > 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("escapes client-supplied text, so a name can't inject markup or fetch URLs", () => {
    const evil = `Evil <img src="http://169.254.169.254/x"><script>alert(1)</script>`;
    const html = renderReportHtml(makeSnapshot({ orgName: evil }), text({ execSummary: evil, notes: evil }));
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain('<img src="http://169.254.169.254');
    expect(html).toContain("&lt;script&gt;");
  });

  it("references no external resources (the renderer would refuse them anyway)", () => {
    const html = renderReportHtml(makeSnapshot(), text());
    expect(html).not.toMatch(/<(img|link|script|iframe)\b[^>]*\b(src|href)=["']https?:/i);
    expect(html).not.toMatch(/url\(\s*["']?https?:/i);
  });

  it("marks drafts and omits the mark once published", () => {
    expect(renderReportHtml(makeSnapshot(), text())).toContain("DRAFT, not yet published");
    expect(renderReportHtml(makeSnapshot(), text({ status: "published", publishedAt: "2026-11-18T00:00:00Z" }))).not.toContain("DRAFT");
  });

  it("shows every timeline milestone with its source and last-verified date", () => {
    const html = renderReportHtml(makeSnapshot(), text());
    for (const m of milestones) {
      expect(html).toContain(m.title);
      expect(html).toContain(m.source.url);
    }
    expect(html).toContain("Last verified");
  });

  it("shows the score math including urgency", () => {
    const s = makeSnapshot({ longRetention: true });
    expect(renderReportHtml(s, text())).toContain(`× ${s.score.urgency.multiplier} = ${s.score.score}`);
  });
});

describe("timeline config", () => {
  it("every milestone has a source URL, a verification date and a status", () => {
    for (const m of milestones) {
      expect(m.source.url).toMatch(/^https:\/\//);
      expect(m.lastVerified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(["final", "draft"]).toContain(m.status);
    }
  });
});

describe("html helper", () => {
  it("escapes interpolated values, including nested arrays", () => {
    const evil = `"><script>x</script>'`;
    expect(html`<p title="${evil}">${[evil, html`<b>${evil}</b>`]}</p>`.value).toBe(
      `<p title="${escapeHtml(evil)}">${escapeHtml(evil)}<b>${escapeHtml(evil)}</b></p>`);
  });
  it("only skips escaping for explicitly trusted constants", () => {
    expect(html`${trusted("<i>ok</i>")}`.value).toBe("<i>ok</i>");
    expect(html`${"<i>no</i>"}`.value).toBe("&lt;i&gt;no&lt;/i&gt;");
  });
  it("drops null, undefined and false", () => {
    expect(html`a${null}${undefined}${false}b`.value).toBe("ab");
  });
});
