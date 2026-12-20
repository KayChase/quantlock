import { describe, expect, it } from "vitest";
import { makeResult } from "./fixtures";
import { findings } from "@/lib/findings";
import { headlineBullets, hostingNote } from "./summary";

describe("headlineBullets", () => {
  it("always returns exactly three bullets", () => {
    for (const opts of [
      {},
      { pq: false },
      { pq: null },
      { tls13: false, legacy: true },
    ]) {
      expect(headlineBullets(makeResult(opts))).toHaveLength(3);
    }
  });

  it("is good news for a quantum-safe site", () => {
    const [pq, proto, cert] = headlineBullets(makeResult());
    expect([pq.tone, proto.tone, cert.tone]).toEqual(["good", "good", "good"]);
  });

  it("says unknown, not no, when PQ is inconclusive", () => {
    expect(headlineBullets(makeResult({ pq: null }))[0].tone).toBe("unknown");
  });

  it("warns about a certificate expiring soon", () => {
    const cert = headlineBullets(makeResult({ daysLeft: 10 }))[2];
    expect(cert.tone).toBe("warn");
    expect(cert.text).toContain("10 days");
  });

  it("keeps headline text free of jargon", () => {
    const text = headlineBullets(makeResult({ pq: false }))
      .map((b) => b.text)
      .join(" ");
    expect(text).not.toMatch(/ML-KEM|X25519|ECDHE|cipher/i);
  });
});

// Detailed advice moved to lib/findings.ts (tested in findings.test.ts).
describe("hostingNote and who gets asked", () => {
  it("doesn't blame the cloud company when only reverse DNS points at it", () => {
    const r = makeResult({ pq: false, provider: "Google Cloud" });
    r.hosting.signals = [{ source: "ptr", detail: "x.googleusercontent.com", provider: "Google Cloud" }];
    expect(findings(r).issues.find((x) => x.id === "no-pq")!.fix).not.toContain("Google Cloud");
    expect(hostingNote(r).body).toContain("Whoever manages that server");
  });

  it("names the managed platform when headers identify it", () => {
    const r = makeResult({ pq: false, legacy: true, provider: "Squarespace" });
    r.hosting.signals = [{ source: "header", detail: "server: Squarespace", provider: "Squarespace" }];
    const f = findings(r);
    expect(f.issues.find((x) => x.id === "no-pq")!.fix).toContain("Ask Squarespace");
    expect(f.issues.find((x) => x.id === "legacy-tls")!.fix).toContain("Ask Squarespace");
    expect(hostingNote(r).body).toContain("served by Squarespace");
  });

  it("gives each piece of advice only once", () => {
    const fixes = findings(makeResult({ pq: false, tls13: false, legacy: true, hsts: null })).issues.map((x) => x.fix);
    expect(new Set(fixes).size).toBe(fixes.length);
  });
});
