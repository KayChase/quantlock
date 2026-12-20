// Turn one scan into a list of named issues: what's wrong, how serious, what it
// means in plain English, what to do, and the exact evidence for IT staff.
//
// Honesty rules (same as the scanner):
// - A finding is only reported when the scan proved it. Anything the scan couldn't
//   answer goes in `notChecked`, never in `passed`.
// - These are weaknesses in how the site sets up encrypted connections, seen from
//   outside like a browser. They are not a check for software bugs, malware or
//   open ports, and the page says so.
import { guidanceFor } from "@/config/providers";
import type { ScanResult, WeakCipherFamily } from "@/lib/types/scan";

export type Severity = "high" | "medium" | "low";

export type Finding = {
  id: string;
  severity: Severity;
  title: string;
  /** What it means, for a non-technical reader. */
  explanation: string;
  /** What to do, addressed to whoever manages the site. */
  fix: string;
  /** Exact technical evidence from the scan. */
  evidence: string;
  /** Public identifiers (CVE, RFC) that IT staff can look up. */
  references?: string[];
};

export type Findings = {
  issues: Finding[];
  /** Short labels of checks that ran and found no problem. */
  passed: string[];
  /** Checks the scan couldn't complete. Never counted as passed. */
  notChecked: string[];
};

const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

const dateFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });

type CipherRule = { severity: Severity; title: string; explanation: string; references: string[] };

// Per family of weak cipher suites. Wording is deliberately concrete: what an
// attacker could do, and how hard it is.
const CIPHER_RULES: Record<WeakCipherFamily["family"], CipherRule> = {
  null: {
    severity: "high",
    title: "Accepts connections with no encryption",
    explanation:
      "Your server agrees to \"NULL\" cipher suites, which set up a connection that isn't encrypted at all. Anyone on the network path could read the traffic.",
    references: ["RFC 9325"],
  },
  anon: {
    severity: "high",
    title: "Accepts connections that don't prove who the server is",
    explanation:
      "Your server agrees to \"anonymous\" cipher suites, which skip the certificate check. An attacker in the middle of the connection could pretend to be your site.",
    references: ["RFC 9325"],
  },
  export: {
    severity: "high",
    title: "Accepts deliberately weakened \"export\" encryption",
    explanation:
      "Your server agrees to 1990s \"export-grade\" cipher suites with tiny keys, which researchers broke in hours using rented cloud computers. Known attacks use them to downgrade connections to that weak encryption.",
    references: ["CVE-2015-0204 (FREAK)", "CVE-2015-4000 (Logjam)"],
  },
  des: {
    severity: "high",
    title: "Accepts single DES encryption",
    explanation:
      "Your server agrees to DES, which uses a 56-bit key. DES keys have been publicly broken by brute force since the late 1990s.",
    references: ["RFC 9325"],
  },
  rc4: {
    severity: "medium",
    title: "Accepts RC4 encryption",
    explanation:
      "Your server agrees to RC4, an encryption method with known statistical flaws that let an attacker recover parts of the traffic. It has been banned from TLS since 2015.",
    references: ["RFC 7465", "CVE-2013-2566", "CVE-2015-2808"],
  },
  "3des": {
    severity: "low",
    title: "Accepts 3DES encryption",
    explanation:
      "Your server agrees to 3DES, an old encryption method with a small block size. Very long connections can leak data (the \"SWEET32\" attack). It's hard to exploit, but there's no reason to keep it.",
    references: ["CVE-2016-2183 (SWEET32)"],
  },
};

const FAMILY_LABEL: Record<WeakCipherFamily["family"], string> = {
  null: "No-encryption (NULL) ciphers",
  anon: "Anonymous ciphers",
  export: "Export-grade ciphers",
  des: "DES ciphers",
  rc4: "RC4 ciphers",
  "3des": "3DES ciphers",
};

export function findings(r: ScanResult): Findings {
  const issues: Finding[] = [];
  const passed: string[] = [];
  const notChecked: string[] = [];
  const managed =
    r.hosting.provider !== null && r.hosting.signals.some((s) => s.provider === r.hosting.provider && s.source !== "ptr");
  const who = managed ? r.hosting.provider! : "whoever manages your website";

  // A server that only speaks broken encryption fails every normal handshake
  // (status no_tls), but the raw probes still show exactly what it accepts.
  if (r.status === "no_tls") {
    weakCipherFindings(r, who, issues, [], []);
    if (issues.length) {
      issues.unshift({
        id: "weak-only",
        severity: "high",
        title: "Only outdated encryption is offered, so current browsers can't connect securely",
        explanation:
          "Your server refused every modern way of setting up an encrypted connection and accepted only the outdated methods listed below. Current browsers refuse those, so visitors get an error page, and any old software that does connect gets weak protection.",
        fix: `Ask ${who} to turn on TLS 1.2 and TLS 1.3 with modern cipher suites (for example ECDHE with AES-GCM), then remove the outdated ones below.`,
        evidence: r.status_detail ?? "No handshake with modern settings succeeded.",
        references: ["RFC 9325"],
      });
    }
    return { issues: sortIssues(issues), passed, notChecked };
  }
  if (r.status !== "ok") return { issues, passed, notChecked };

  certificateFindings(r, issues, passed, notChecked);

  // ---- protocol versions
  const versions = r.tls_versions;
  if (versions.state === "completed" || versions.results.length) {
    const on = (v: string) => versions.results.find((x) => x.version === v)?.supported;
    const legacyOn = ["TLSv1.0", "TLSv1.1"].filter((v) => on(v) === true);
    if (legacyOn.length) {
      issues.push({
        id: "legacy-tls",
        severity: "medium",
        title: `Old security versions still turned on (${legacyOn.map((v) => v.replace("TLSv", "TLS ")).join(" and ")})`,
        explanation:
          "These versions are from 1999 and 2006 and were officially retired in 2021. They lack modern protections, and no current browser needs them. Leaving them on mainly helps attackers try downgrade tricks.",
        fix: `Ask ${who} to turn off TLS 1.0 and TLS 1.1 and keep TLS 1.2 and 1.3.`,
        evidence: versions.results.map((v) => `${v.version}: ${fmtBool(v.supported)}`).join(", "),
        references: ["RFC 8996"],
      });
    } else if (["TLSv1.0", "TLSv1.1"].every((v) => on(v) === false)) {
      passed.push("Old security versions (TLS 1.0 and 1.1) are turned off");
    } else {
      notChecked.push("Whether TLS 1.0 and 1.1 are turned off");
    }

    const tls13 = on("TLSv1.3");
    if (tls13 === false) {
      issues.push({
        id: "no-tls13",
        severity: "medium",
        title: "The current security standard (TLS 1.3) isn't supported",
        explanation:
          "TLS 1.3 is faster and removes many older weaknesses. It's also required for quantum-safe encryption, so without it the next upgrade can't happen.",
        fix: `Ask ${who} to turn on TLS 1.3.`,
        evidence: `TLSv1.3: off. Highest version accepted: ${highestVersion(r) ?? "unknown"}.`,
        references: ["RFC 8446"],
      });
    } else if (tls13 === true) {
      passed.push("Supports the current security standard (TLS 1.3)");
    } else {
      notChecked.push("TLS 1.3 support");
    }
  } else {
    notChecked.push("Which TLS versions are turned on");
  }

  // ---- quantum-safe key exchange
  if (r.pq.supported === false) {
    issues.push({
      id: "no-pq",
      severity: "medium",
      title: "No quantum-safe encryption yet",
      explanation:
        "Your site agrees on encryption keys using methods a future quantum computer could break. Someone could record traffic today and decrypt it years from now (\"harvest now, decrypt later\"). It matters most for records that must stay private for years: health, student, legal or financial data.",
      fix: guidanceFor(managed ? r.hosting.provider : null).advice,
      evidence: `Hybrid ML-KEM groups accepted: none of ${r.pq.groups.map((g) => g.group).join(", ")}. Browser-style handshake negotiated: ${r.default_handshake.negotiated_group ?? "n/a"}.`,
      references: ["FIPS 203 (ML-KEM)", "NIST IR 8547"],
    });
  } else if (r.pq.supported === true) {
    passed.push(`Uses quantum-safe encryption (${r.pq.groups.filter((g) => g.supported).map((g) => g.group).join(", ")})`);
  } else {
    notChecked.push("Quantum-safe encryption");
  }

  weakCipherFindings(r, who, issues, passed, notChecked);

  // ---- HTTP headers (only when the HTTPS request worked)
  if (r.http.state === "completed") {
    if (!r.http.hsts) {
      issues.push({
        id: "no-hsts",
        severity: "low",
        title: "Browsers aren't told to always use a secure connection",
        explanation:
          "Without this setting (HSTS), a visitor who types your address without \"https\" can be quietly redirected by an attacker on public Wi-Fi before the secure connection starts.",
        fix: `Ask ${who} to add the header "Strict-Transport-Security: max-age=31536000; includeSubDomains" once every subdomain works over HTTPS.`,
        evidence: "No Strict-Transport-Security header in the HTTPS response.",
        references: ["RFC 6797"],
      });
    } else if (r.http.hsts_max_age !== null && r.http.hsts_max_age < 15_552_000) {
      issues.push({
        id: "short-hsts",
        severity: "low",
        title: "The \"always use a secure connection\" setting expires quickly",
        explanation:
          "Your site sends HSTS, but browsers forget it after a short time, which leaves the same gap HSTS is meant to close.",
        fix: `Ask ${who} to raise max-age to at least 31536000 (one year).`,
        evidence: `Strict-Transport-Security: ${r.http.hsts}`,
        references: ["RFC 6797"],
      });
    } else {
      passed.push("Tells browsers to always use a secure connection (HSTS)");
    }

    const server = r.http.server_header;
    if (server && /\/\s*\d/.test(server)) {
      issues.push({
        id: "server-version",
        severity: "low",
        title: "Your server announces its software version",
        explanation:
          "Every response names the exact web server software and version. That doesn't make the site vulnerable by itself, but it tells attackers which known bugs to try first, especially if the version is out of date.",
        fix: `Ask ${who} to hide the version in the Server header (for example "server_tokens off" in nginx or "ServerTokens Prod" in Apache) and confirm the software is up to date.`,
        evidence: `Server: ${server}`,
      });
    }
  } else {
    notChecked.push("Security headers (HSTS)");
  }

  return { issues: sortIssues(issues), passed, notChecked };
}

function sortIssues(issues: Finding[]): Finding[] {
  return issues.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

function certificateFindings(r: ScanResult, issues: Finding[], passed: string[], notChecked: string[]): void {
  const c = r.certificate;
  const leaf = c.leaf;
  if (c.state !== "completed" || !leaf) {
    notChecked.push("The security certificate");
    return;
  }
  const certEvidence = `Subject ${leaf.subject}; issuer ${leaf.issuer}; ${leaf.key_type}${leaf.key_size ? `-${leaf.key_size}` : ""}; signature ${leaf.signature_algorithm}; valid ${dateFmt.format(new Date(leaf.not_before))} to ${dateFmt.format(new Date(leaf.not_after))}.`;
  const before = issues.length;

  if (leaf.days_until_expiry < 0) {
    issues.push({
      id: "cert-expired",
      severity: "high",
      title: "The security certificate has expired",
      explanation: `It expired on ${dateFmt.format(new Date(leaf.not_after))}. Browsers show visitors a full-page warning, and people who click through can't tell your real site from an impostor.`,
      fix: "Renew the certificate now and set it to renew automatically.",
      evidence: certEvidence,
    });
  } else if (c.trusted === false) {
    issues.push({
      id: "cert-untrusted",
      severity: "high",
      title: leaf.self_signed ? "The security certificate is self-signed" : "Browsers don't trust the security certificate",
      explanation:
        "Browsers show visitors a warning page. Visitors who get used to clicking past warnings can't tell your real site from an impostor.",
      fix: "Install a certificate from a recognized certificate authority (free ones are available from Let's Encrypt), including the full chain.",
      evidence: `${c.verify_message ?? "verification failed"}${c.verify_code !== null ? ` (code ${c.verify_code})` : ""}. ${certEvidence}`,
    });
  }
  if (c.hostname_match === false) {
    issues.push({
      id: "cert-name-mismatch",
      severity: "high",
      title: "The security certificate is for a different web address",
      explanation: `The certificate doesn't cover ${r.hostname}, so browsers warn visitors that the site may be an impostor.`,
      fix: `Get a certificate that includes ${r.hostname}.`,
      evidence: `Names on the certificate: ${leaf.sans.join(", ") || leaf.subject}.`,
    });
  }
  if (leaf.days_until_expiry >= 0 && leaf.days_until_expiry < 30) {
    issues.push({
      id: "cert-expiring",
      severity: "medium",
      title: `The security certificate expires in ${leaf.days_until_expiry} days`,
      explanation: "If it isn't renewed in time, visitors will see a warning page and many won't continue.",
      fix: "Renew it now, and check that automatic renewal is set up so this doesn't depend on someone remembering.",
      evidence: certEvidence,
    });
  }
  if (leaf.key_type === "RSA" && leaf.key_size !== null && leaf.key_size < 2048) {
    issues.push({
      id: "cert-weak-key",
      severity: "high",
      title: `The certificate's key is too short (RSA ${leaf.key_size}-bit)`,
      explanation: "Keys this short are considered breakable today. Current standards require at least 2048 bits.",
      fix: "Replace the certificate with a new one using an RSA 2048-bit (or larger) or an elliptic-curve key.",
      evidence: certEvidence,
    });
  }
  if (/sha1|md5/i.test(leaf.signature_algorithm)) {
    issues.push({
      id: "cert-weak-signature",
      severity: "high",
      title: "The certificate uses an outdated signature method",
      explanation: `It's signed with ${leaf.signature_algorithm}, which is no longer considered secure: certificates can be forged with it.`,
      fix: "Replace the certificate with one signed using SHA-256 or stronger.",
      evidence: certEvidence,
    });
  }
  if (issues.length === before) passed.push(`Valid, trusted security certificate (until ${dateFmt.format(new Date(leaf.not_after))})`);
}

function weakCipherFindings(r: ScanResult, who: string, issues: Finding[], passed: string[], notChecked: string[]): void {
  // Results stored before this check existed have no legacy_crypto at all.
  const lc = (r as Partial<ScanResult>).legacy_crypto;
  if (!lc || lc.state === "not_checked") {
    notChecked.push("Weak encryption methods (RC4, 3DES, export, NULL) and SSL 3.0");
    return;
  }
  if (lc.ssl3_supported === true) {
    issues.push({
      id: "ssl3",
      severity: "high",
      title: "The obsolete SSL 3.0 protocol is still turned on",
      explanation:
        "SSL 3.0 is from 1996 and has a known flaw (POODLE) that lets an attacker decrypt parts of a connection. It was formally banned in 2015.",
      fix: `Ask ${who} to turn off SSL 3.0 completely.`,
      evidence: "The server answered an SSL 3.0 ClientHello with an SSL 3.0 ServerHello.",
      references: ["CVE-2014-3566 (POODLE)", "RFC 7568"],
    });
  } else if (lc.ssl3_supported === false) {
    passed.push("SSL 3.0 is turned off");
  } else {
    notChecked.push("SSL 3.0");
  }

  for (const fam of lc.families) {
    const rule = CIPHER_RULES[fam.family];
    if (fam.supported === true) {
      issues.push({
        id: `cipher-${fam.family}`,
        severity: rule.severity,
        title: rule.title,
        explanation: rule.explanation,
        fix: `Ask ${who} to remove these cipher suites from the server's TLS configuration: ${fam.accepted.join(", ")}.`,
        evidence: `Server accepted: ${fam.accepted.join(", ")}.`,
        references: rule.references,
      });
    } else if (fam.supported === false) {
      passed.push(`${FAMILY_LABEL[fam.family]} are refused`);
    } else {
      notChecked.push(FAMILY_LABEL[fam.family]);
    }
  }
}

function highestVersion(r: ScanResult): string | null {
  const on = r.tls_versions.results.filter((v) => v.supported).map((v) => v.version).sort();
  return on.at(-1) ?? null;
}

function fmtBool(v: boolean | null): string {
  return v === null ? "unknown" : v ? "on" : "off";
}

export function severityCounts(issues: Finding[]): Record<Severity, number> {
  return {
    high: issues.filter((i) => i.severity === "high").length,
    medium: issues.filter((i) => i.severity === "medium").length,
    low: issues.filter((i) => i.severity === "low").length,
  };
}
