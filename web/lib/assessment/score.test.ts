import { describe, expect, it } from "vitest";
import { type Answers, questions } from "@/config/questionnaire";
import { components, urgency } from "@/config/scoring";
import { fullAnswersNoSensitive, target, withSensitive } from "./fixtures";
import { computeScore } from "./score";
import type { TargetInput } from "./types";

const score = (targets: TargetInput[], answers: Answers = fullAnswersNoSensitive) =>
  computeScore({ orgName: "Test", targets, answers });

describe("edge cases from the spec", () => {
  it("all unreachable: no score, honest reason, never a fake number", () => {
    const r = score([target({ status: "unreachable" }), target({ status: "unreachable" }), target({ protocol: "smtp", status: "unreachable" })]);
    expect(r.score).toBeNull();
    expect(r.band).toBeNull();
    expect(r.reason).toMatch(/could be reached/);
  });

  it("nothing scanned yet: no score", () => {
    expect(score([]).score).toBeNull();
    expect(score([target({ never: true })]).reason).toMatch(/could be reached/);
  });

  it("all PQ-ready with everything known: 100", () => {
    const r = score([target(), target(), target({ protocol: "smtp" })]);
    expect(r.score).toBe(100);
    expect(r.band).toBe("On track");
  });

  it("mixed estate: exact, explainable number", () => {
    // 4 websites reachable: 2 PQ (TLS1.3, legacy off), 1 TLS1.3 no PQ legacy on, 1 TLS1.2-only legacy off.
    // 1 unreachable website. 1 mail server TLS1.3 without PQ. All questions answered, no sensitive data.
    const r = score([
      target(), target(),
      target({ pq: false, legacy: true }),
      target({ pq: false, tls13: false }),
      target({ status: "unreachable" }),
      target({ protocol: "smtp", pq: false }),
    ]);
    const v = Object.fromEntries(r.components.map((c) => [c.key, c.value]));
    expect(v.pq).toBe(50);          // 2/4
    expect(v.tls13).toBe(75);       // 3/4
    expect(v.legacy).toBe(75);      // 3/4
    expect(v.email).toBe(60);       // TLS 1.3 only
    // completeness: 1 gap (unreachable site) / (6 targets + 9 visible questions)
    expect(v.completeness).toBe(93.3);
    // base = (50*40 + 75*20 + 75*15 + 60*15 + 93.33*10) / 100 = 64.58
    expect(r.base).toBe(64.6);
    expect(r.score).toBe(65); // urgency 1.0
    expect(r.band).toBe("Making progress");
    // Same estate, student records kept 10+ years: the example on /how-we-score.
    const sensitive = computeScore({ orgName: "Test", targets: [
      target(), target(), target({ pq: false, legacy: true }), target({ pq: false, tls13: false }),
      target({ status: "unreachable" }), target({ protocol: "smtp", pq: false }),
    ], answers: withSensitive("gt10") });
    expect(sensitive.score).toBe(54);
    expect(sensitive.band).toBe("Behind");
  });

  it("lots of I don't know: lower score than the same systems fully answered", () => {
    const sites = [target(), target({ pq: false })];
    const idk: Answers = Object.fromEntries(questions.map((q) => [q.key, { value: null, unknown: true }]));
    const known = score(sites);
    const unknown = score(sites, idk);
    expect(unknown.score!).toBeLessThan(known.score!);
    expect(unknown.counts.unknownAnswers).toBeGreaterThanOrEqual(10);
    // "I don't know" on sensitive data is treated as "some sensitive data", raising urgency.
    expect(unknown.urgency.multiplier).toBeGreaterThan(1);
  });

  it("a blank questionnaire counts every question as a gap", () => {
    const r = score([target()], {});
    const c = r.components.find((x) => x.key === "completeness")!;
    expect(c.value).toBeLessThan(20);
    expect(r.score!).toBeLessThan(100);
  });
});

describe("rules", () => {
  it("no mail servers: email is left out and the other weights scale up", () => {
    const r = score([target()]);
    const email = r.components.find((c) => c.key === "email")!;
    expect(email.value).toBeNull();
    expect(email.effectiveWeight).toBe(0);
    const total = r.components.reduce((s, c) => s + c.effectiveWeight, 0);
    expect(Math.round(total)).toBe(100);
  });

  it("an inconclusive PQ check counts as not quantum-safe", () => {
    const r = score([target({ pq: null })]);
    expect(r.components.find((c) => c.key === "pq")!.value).toBe(0);
  });

  it("unconfirmed legacy TLS counts as on", () => {
    expect(score([target({ legacy: null })]).components.find((c) => c.key === "legacy")!.value).toBe(0);
  });

  it("a site with no TLS at all fails every web check", () => {
    const r = score([target({ status: "no_tls", pq: false, tls13: false })]);
    for (const k of ["pq", "tls13", "legacy"]) expect(r.components.find((c) => c.key === k)!.value).toBe(0);
  });

  it("never-scanned systems are gaps, not passes", () => {
    const a = score([target()]);
    const b = score([target(), target({ never: true })]);
    expect(b.score!).toBeLessThan(a.score!);
  });

  it("email credit: PQ 100, TLS1.3 60, older TLS 30, plaintext 0", () => {
    const mail = (o: Parameters<typeof target>[0]) => score([target(), target({ protocol: "smtp", ...o })]).components.find((c) => c.key === "email")!.value;
    expect(mail({})).toBe(100);
    expect(mail({ pq: false })).toBe(60);
    expect(mail({ pq: false, tls13: false })).toBe(30);
    expect(mail({ status: "no_tls", pq: false, tls13: false })).toBe(0);
  });
});

describe("urgency multiplier", () => {
  const mixed = () => [target(), target({ pq: false }), target({ pq: false, tls13: false, legacy: true })];

  it("long retention of sensitive data lowers the score; never raises it", () => {
    const none = score(mixed()).score!;
    const short = score(mixed(), withSensitive("lt2")).score!;
    const medium = score(mixed(), withSensitive("2to10")).score!;
    const long = score(mixed(), withSensitive("gt10")).score!;
    expect(short).toBe(none);
    expect(medium).toBeLessThan(short);
    expect(long).toBeLessThan(medium);
  });

  it("sensitive data with unknown retention is treated as the longest period", () => {
    expect(score(mixed(), withSensitive(null)).urgency.multiplier).toBe(urgency.long.multiplier);
  });

  it("a perfect estate stays at 100 regardless of urgency", () => {
    expect(score([target()], withSensitive("gt10")).score).toBe(100);
  });
});

describe("properties", () => {
  const rand = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  it("score is always within 0–100 and weights sum to 100", () => {
    const r = rand(42);
    for (let i = 0; i < 300; i++) {
      const ts = Array.from({ length: 1 + Math.floor(r() * 8) }, () =>
        target({
          protocol: r() < 0.3 ? "smtp" : "https",
          status: r() < 0.15 ? "unreachable" : r() < 0.05 ? "no_tls" : "ok",
          pq: r() < 0.5, tls13: r() < 0.7, legacy: r() < 0.3 ? null : r() < 0.5,
          never: r() < 0.05,
        }));
      const s = score(ts, r() < 0.5 ? fullAnswersNoSensitive : withSensitive("gt10"));
      if (s.score !== null) {
        expect(s.score).toBeGreaterThanOrEqual(0);
        expect(s.score).toBeLessThanOrEqual(100);
        expect(Math.round(s.components.reduce((a, c) => a + c.effectiveWeight, 0))).toBe(100);
      }
    }
  });

  it("making one more site quantum-safe never lowers the score", () => {
    const before = score([target({ pq: false }), target({ pq: false }), target()]);
    const after = score([target(), target({ pq: false }), target()]);
    expect(after.score!).toBeGreaterThan(before.score!);
  });

  it("documents a weight for every component it computes", () => {
    expect(components.reduce((s, c) => s + c.weight, 0)).toBe(100);
  });
});
