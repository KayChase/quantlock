import { describe, expect, it } from "vitest";
import { type AlertRow, alertEmail, alertSentence, digestDue, digestEmail } from "./messages";

const a = (kind: AlertRow["kind"], payload: Record<string, unknown>): AlertRow =>
  ({ id: kind, kind, severity: "info", payload, created_at: "2026-11-18T00:00:00Z" });

describe("alert wording", () => {
  it("celebrates becoming quantum-safe", () => {
    expect(alertSentence(a("became_pq_ready", { hostname: "a.org" }))).toBe("Good news: a.org now uses quantum-safe encryption.");
  });
  it("translates technical regression reasons into plain English", () => {
    const s = alertSentence(a("regressed", { hostname: "a.org", reasons: ["posture went from pq_ready to legacy", "TLS 1.0/1.1 was turned back on"] }));
    expect(s).toBe("a.org became less secure: quantum-safe encryption was turned off; old, weak encryption versions were turned back on.");
    expect(s).not.toMatch(/pq_ready|posture|TLS 1\.0/);
  });
  it("says each plain-English reason once even when technical reasons overlap", () => {
    const s = alertSentence(a("regressed", { hostname: "b.org", reasons: ["posture went from pq_ready to legacy", "quantum-safe key exchange is no longer offered"] }));
    expect(s).toBe("b.org became less secure: quantum-safe encryption was turned off.");
  });
  it("counts days on expiring certificates", () => {
    expect(alertSentence(a("cert_expiring", { hostname: "a.org", days_left: 1 }))).toMatch(/expires in 1 day\./);
  });
  it("summarizes long subdomain lists", () => {
    const names = Array.from({ length: 7 }, (_, i) => `h${i}.a.org`);
    expect(alertSentence(a("new_subdomain", { root: "a.org", names, count: 7 }))).toMatch(/7 new addresses.*h4\.a\.org, …/);
  });
});

describe("alertEmail", () => {
  it("puts problems first and good news last, with a count in the subject", () => {
    const m = alertEmail("Springfield", [a("became_pq_ready", { hostname: "g.org" }), a("regressed", { hostname: "b.org", reasons: [] })], "https://x/portal");
    expect(m.subject).toBe("1 change to review: Springfield");
    expect(m.text.indexOf("b.org")).toBeLessThan(m.text.indexOf("g.org"));
  });
  it("uses a good-news subject when nothing is wrong", () => {
    expect(alertEmail("S", [a("became_pq_ready", { hostname: "g.org" })], "u").subject).toMatch(/^Good news/);
  });
  it("escapes everything in the HTML version", () => {
    const m = alertEmail(`<b>Org</b>`, [a("unreachable", { hostname: `<img src=x onerror=alert(1)>` })], `"><script>`);
    expect(m.html).not.toMatch(/<img|<script|<b>Org/);
  });
});

describe("digest", () => {
  const base = { orgName: "S", period: "weekly" as const, alerts: [], openActions: 4, doneSince: 1, topAction: "Fix X" };
  it("reports score movement", () => {
    expect(digestEmail({ ...base, scoreNow: 60, scoreBefore: 52 }, "u").text).toMatch(/60 out of 100, up 8/);
    expect(digestEmail({ ...base, scoreNow: 50, scoreBefore: 52 }, "u").text).toMatch(/down 2/);
    expect(digestEmail({ ...base, scoreNow: null, scoreBefore: null }, "u").text).toMatch(/enough data/);
  });
  it("is due on schedule only", () => {
    const now = new Date("2026-11-18T00:00:00Z");
    expect(digestDue({ digest: "weekly", last_digest_at: "2026-11-10T00:00:00Z" }, now, "2026-01-01")).toBe(true);
    expect(digestDue({ digest: "weekly", last_digest_at: "2026-11-15T00:00:00Z" }, now, "2026-01-01")).toBe(false);
    expect(digestDue({ digest: "monthly", last_digest_at: "2026-11-01T00:00:00Z" }, now, "2026-01-01")).toBe(false);
    expect(digestDue({ digest: "off", last_digest_at: null }, now, "2020-01-01")).toBe(false);
    expect(digestDue({ digest: "weekly", last_digest_at: null }, now, "2026-11-17T00:00:00Z")).toBe(false); // new members wait a week
  });
});
