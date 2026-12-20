import { describe, expect, it } from "vitest";
import { attackPaths, MAPPED_FINDING_IDS } from "@/lib/attack-paths";
import { findings } from "@/lib/findings";
import { makeResult } from "@/lib/free-check/fixtures";

const keys = (r: ReturnType<typeof makeResult>) => attackPaths(findings(r).issues).map((p) => p.key);

describe("attackPaths", () => {
  it("a clean site has no attack paths", () => {
    expect(attackPaths(findings(makeResult()).issues)).toEqual([]);
  });

  it("ranks by practicality, not severity: café Wi-Fi impersonation beats SSL 3.0", () => {
    // SSL 3.0 is a high-severity finding, but current browsers refuse it.
    expect(keys(makeResult({ ssl3: true, trusted: false }))).toEqual(["impersonation", "broken-encryption"]);
  });

  it("puts harvest-now-decrypt-later last, as a long-term risk", () => {
    const k = keys(makeResult({ pq: false, hsts: null, legacy: true }));
    expect(k).toEqual(["downgrade-to-http", "old-devices", "harvest-now"]);
  });

  it("groups several findings into one scenario and names every fix that closes it", () => {
    const paths = attackPaths(findings(makeResult({ ssl3: true, weak: { export: ["X"], null: ["Y"] } })).issues);
    expect(paths).toHaveLength(1);
    expect(paths[0].key).toBe("broken-encryption");
    expect(paths[0].blockedBy).toHaveLength(3);
  });

  it("explains a server that only speaks weak encryption", () => {
    expect(keys(makeResult({ status: "no_tls", weak: { rc4: ["X"] } }))).toEqual(["broken-encryption", "old-devices"]);
  });

  it("every finding that can occur maps to a scenario, except a merely expiring certificate", () => {
    const r = makeResult({
      pq: false, tls13: false, legacy: true, ssl3: true, hsts: null, daysLeft: 5, server: "nginx/1.2",
      hostnameMatch: false, weak: { rc4: ["A"], "3des": ["B"], des: ["C"], export: ["D"], null: ["E"], anon: ["F"] },
    });
    Object.assign(r.certificate.leaf!, { key_type: "RSA", key_size: 1024, signature_algorithm: "sha1WithRSAEncryption" });
    const unmapped = findings(r).issues.map((i) => i.id).filter((id) => !MAPPED_FINDING_IDS.has(id));
    expect(unmapped).toEqual(["cert-expiring"]);
  });

  it("describes risk without exploit instructions or tool names", () => {
    const r = makeResult({ pq: false, legacy: true, ssl3: true, hsts: null, trusted: false, server: "nginx/1.2", weak: { rc4: ["A"] } });
    const text = JSON.stringify(attackPaths(findings(r).issues)).toLowerCase();
    for (const word of ["sslstrip", "bettercap", "metasploit", "mitmproxy", "aircrack", "run the", "step 1"]) {
      expect(text).not.toContain(word);
    }
  });
});
