import { describe, expect, it } from "vitest";
import { gradeRules } from "@/config/grading";
import { makeResult } from "./fixtures";
import { gradeResult } from "./grade";

describe("gradeResult", () => {
  it.each([
    ["A: PQ, legacy off, valid cert", {}, "A"],
    ["B: PQ but legacy on", { legacy: true }, "B"],
    [
      "B: PQ but legacy unknown (unknown never earns credit)",
      { legacy: null },
      "B",
    ],
    ["C: TLS 1.3, no PQ, legacy off", { pq: false }, "C"],
    ["D: TLS 1.3, no PQ, legacy on", { pq: false, legacy: true }, "D"],
    ["D: no TLS 1.3, legacy off", { pq: false, tls13: false }, "D"],
    [
      "F: no TLS 1.3, legacy on",
      { pq: false, tls13: false, legacy: true },
      "F",
    ],
    ["F: untrusted cert beats PQ", { trusted: false }, "F"],
    ["F: hostname mismatch", { hostnameMatch: false }, "F"],
  ] as const)("%s", (_, opts, expected) => {
    expect(gradeResult(makeResult(opts)).grade).toBe(expected);
  });

  it.each(["unreachable", "blocked", "invalid", "no_tls", "error"] as const)(
    "gives no grade when status is %s",
    (status) => {
      expect(gradeResult(makeResult({ status })).grade).toBeNull();
    },
  );

  it("refuses to guess when the PQ check was inconclusive", () => {
    expect(gradeResult(makeResult({ pq: null })).grade).toBeNull();
  });

  it("refuses to guess when TLS 1.3 support is unknown", () => {
    expect(gradeResult(makeResult({ tls13: null })).grade).toBeNull();
  });

  it("documents every grade it can produce", () => {
    expect(gradeRules.map((r) => r.grade)).toEqual(["A", "B", "C", "D", "F"]);
  });

  it("fails a quantum-safe site that still accepts broken encryption", () => {
    const g = gradeResult(makeResult({ ssl3: true, weak: { export: ["TLS_RSA_EXPORT_WITH_RC4_40_MD5"] } }));
    expect(g.grade).toBe("F");
    expect(g.reason).toContain("SSL 3.0");
    expect(g.reason).toContain("export ciphers");
  });

  it("doesn't fail a site for 3DES/RC4 or for probes we couldn't complete", () => {
    expect(gradeResult(makeResult({ weak: { "3des": ["X"], rc4: ["Y"] } })).grade).toBe("A");
    expect(gradeResult(makeResult({ ssl3: null, weakUnknown: ["null"] })).grade).toBe("A");
    expect(gradeResult(makeResult({ noLegacyCrypto: true })).grade).toBe("A");
  });

  it("fails a site that only accepts weak encryption, and doesn't grade an ordinary no-TLS site", () => {
    expect(gradeResult(makeResult({ status: "no_tls", weak: { rc4: ["X"] } })).grade).toBe("F");
    expect(gradeResult(makeResult({ status: "no_tls" })).grade).toBeNull();
  });
});

