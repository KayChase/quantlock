import { describe, expect, it } from "vitest";
import { findings, severityCounts } from "@/lib/findings";
import { makeResult } from "@/lib/free-check/fixtures";
import type { ScanResult } from "@/lib/types/scan";

const ids = (r: ScanResult) => findings(r).issues.map((i) => i.id);

describe("findings", () => {
  it("a well-configured site has no issues and lists what passed", () => {
    const f = findings(makeResult());
    expect(f.issues).toEqual([]);
    expect(f.notChecked).toEqual([]);
    expect(f.passed).toEqual(
      expect.arrayContaining([
        "Supports the current security standard (TLS 1.3)",
        "SSL 3.0 is turned off",
        "RC4 ciphers are refused",
        "3DES ciphers are refused",
      ]),
    );
  });

  it("reports nothing for a site we couldn't scan", () => {
    expect(findings(makeResult({ status: "unreachable" }))).toEqual({ issues: [], passed: [], notChecked: [] });
  });

  it("names each accepted weak cipher suite exactly, with its CVE", () => {
    const f = findings(makeResult({ weak: { "3des": ["TLS_RSA_WITH_3DES_EDE_CBC_SHA"], rc4: ["TLS_RSA_WITH_RC4_128_SHA"] } }));
    const tdes = f.issues.find((i) => i.id === "cipher-3des")!;
    expect(tdes.severity).toBe("low");
    expect(tdes.evidence).toContain("TLS_RSA_WITH_3DES_EDE_CBC_SHA");
    expect(tdes.fix).toContain("TLS_RSA_WITH_3DES_EDE_CBC_SHA");
    expect(tdes.references).toContain("CVE-2016-2183 (SWEET32)");
    expect(f.issues.find((i) => i.id === "cipher-rc4")!.severity).toBe("medium");
    expect(f.passed).not.toContain("3DES ciphers are refused");
  });

  it.each([
    ["null", "high"],
    ["anon", "high"],
    ["export", "high"],
    ["des", "high"],
  ] as const)("%s ciphers are %s severity", (family, severity) => {
    const f = findings(makeResult({ weak: { [family]: ["X"] } }));
    expect(f.issues.find((i) => i.id === `cipher-${family}`)?.severity).toBe(severity);
  });

  it("SSL 3.0 is a high finding citing POODLE", () => {
    const i = findings(makeResult({ ssl3: true })).issues.find((x) => x.id === "ssl3")!;
    expect(i.severity).toBe("high");
    expect(i.references).toContain("CVE-2014-3566 (POODLE)");
  });

  it("an unanswered probe is 'not checked', never 'passed'", () => {
    const f = findings(makeResult({ weakUnknown: ["rc4"], ssl3: null }));
    expect(f.notChecked).toEqual(expect.arrayContaining(["RC4 ciphers", "SSL 3.0"]));
    expect(f.passed).not.toContain("RC4 ciphers are refused");
    expect(f.passed).not.toContain("SSL 3.0 is turned off");
  });

  it("results saved before the weak-cipher check existed say so instead of passing", () => {
    const f = findings(makeResult({ noLegacyCrypto: true }));
    expect(f.notChecked).toContain("Weak encryption methods (RC4, 3DES, export, NULL) and SSL 3.0");
    expect(f.passed.some((p) => /cipher|SSL 3/.test(p))).toBe(false);
  });

  it("legacy TLS versions name which ones are on", () => {
    const i = findings(makeResult({ legacy: true })).issues.find((x) => x.id === "legacy-tls")!;
    expect(i.title).toContain("TLS 1.0");
    expect(i.title).not.toContain("TLS 1.1");
    expect(i.references).toEqual(["RFC 8996"]);
  });

  it("unknown TLS versions are not checked, not passed", () => {
    const f = findings(makeResult({ legacy: null }));
    expect(f.notChecked).toContain("Whether TLS 1.0 and 1.1 are turned off");
    expect(ids(makeResult({ legacy: null }))).not.toContain("legacy-tls");
  });

  it("no TLS 1.3 and no quantum-safe encryption are both reported", () => {
    expect(ids(makeResult({ tls13: false, pq: false }))).toEqual(expect.arrayContaining(["no-tls13", "no-pq"]));
    expect(findings(makeResult({ pq: null })).notChecked).toContain("Quantum-safe encryption");
  });

  it("quantum-safe advice uses verified provider guidance when the host is known", () => {
    const r = makeResult({ pq: false, provider: "Cloudflare" });
    r.hosting.signals = [{ source: "header", detail: "server: cloudflare", provider: "Cloudflare" }];
    expect(findings(r).issues.find((i) => i.id === "no-pq")!.fix).toContain("orange cloud");
  });

  describe("certificate", () => {
    it("expired beats untrusted and is high", () => {
      const f = findings(makeResult({ daysLeft: -3, trusted: false }));
      expect(ids(makeResult({ daysLeft: -3, trusted: false }))).toContain("cert-expired");
      expect(f.issues.map((i) => i.id)).not.toContain("cert-untrusted");
    });

    it("expiring soon is medium; name mismatch is high", () => {
      expect(findings(makeResult({ daysLeft: 10 })).issues[0]).toMatchObject({ id: "cert-expiring", severity: "medium" });
      expect(findings(makeResult({ hostnameMatch: false })).issues[0]).toMatchObject({ id: "cert-name-mismatch", severity: "high" });
    });

    it("self-signed certificates are named as such", () => {
      const r = makeResult({ trusted: false });
      r.certificate.leaf!.self_signed = true;
      expect(findings(r).issues[0].title).toBe("The security certificate is self-signed");
    });

    it("short RSA keys and SHA-1 signatures are high", () => {
      const r = makeResult();
      Object.assign(r.certificate.leaf!, { key_type: "RSA", key_size: 1024, signature_algorithm: "sha1WithRSAEncryption" });
      expect(ids(r)).toEqual(expect.arrayContaining(["cert-weak-key", "cert-weak-signature"]));
    });

    it("a good certificate passes; an unread one is not checked", () => {
      expect(findings(makeResult()).passed.some((p) => p.startsWith("Valid, trusted security certificate"))).toBe(true);
      const r = makeResult();
      r.certificate.state = "error";
      expect(findings(r).notChecked).toContain("The security certificate");
    });
  });

  describe("headers", () => {
    it("missing or short HSTS is low", () => {
      expect(findings(makeResult({ hsts: null })).issues[0]).toMatchObject({ id: "no-hsts", severity: "low" });
      const r = makeResult({ hsts: "max-age=300" });
      r.http.hsts_max_age = 300;
      expect(ids(r)).toContain("short-hsts");
    });

    it("flags a Server header that reveals a version, not one that doesn't", () => {
      expect(ids(makeResult({ server: "Apache/2.4.29 (Ubuntu)" }))).toContain("server-version");
      expect(ids(makeResult({ server: "nginx/1.14.0" }))).toContain("server-version");
      expect(ids(makeResult({ server: "cloudflare" }))).not.toContain("server-version");
      expect(ids(makeResult({ server: "Apache" }))).not.toContain("server-version");
    });
  });

  it("sorts high before medium before low, and counts them", () => {
    const f = findings(makeResult({ hsts: null, legacy: true, ssl3: true }));
    expect(f.issues.map((i) => i.severity)).toEqual(["high", "medium", "low"]);
    expect(severityCounts(f.issues)).toEqual({ high: 1, medium: 1, low: 1 });
  });

  it("every issue has plain text, a fix and evidence", () => {
    const f = findings(
      makeResult({ pq: false, tls13: false, legacy: true, ssl3: true, hsts: null, daysLeft: 5, server: "nginx/1.2", weak: { rc4: ["A"], "3des": ["B"], des: ["C"], export: ["D"], null: ["E"], anon: ["F"] } }),
    );
    expect(f.issues.length).toBeGreaterThanOrEqual(13);
    for (const i of f.issues) {
      expect(i.title).toBeTruthy();
      expect(i.explanation.length).toBeGreaterThan(40);
      expect(i.fix).toBeTruthy();
      expect(i.evidence).toBeTruthy();
    }
    expect(new Set(f.issues.map((i) => i.id)).size).toBe(f.issues.length);
  });

  it("explains a server that only speaks weak encryption", () => {
    const f = findings(makeResult({ status: "no_tls", weak: { rc4: ["TLS_ECDHE_RSA_WITH_RC4_128_SHA"] } }));
    expect(f.issues.map((i) => i.id)).toEqual(["weak-only", "cipher-rc4"]);
    expect(f.issues[0].severity).toBe("high");
    expect(f.passed).toEqual([]);
  });
});

