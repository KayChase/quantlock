import type { Grade } from "@/config/grading";
import type { ScanResult } from "@/lib/types/scan";

export type GradeOutcome =
  { grade: Grade; reason: string } | { grade: null; reason: string };

function versionSupported(r: ScanResult, v: "TLSv1.3"): boolean | null {
  return r.tls_versions.results.find((x) => x.version === v)?.supported ?? null;
}

/**
 * Rules documented in config/grading.ts. Unknowns never earn credit.
 * `reason` is shown to visitors, so it is plain English and specific to this site.
 */
export function gradeResult(r: ScanResult): GradeOutcome {
  if (r.status === "no_tls" && weakOnly(r)) {
    return {
      grade: "F",
      reason: "The site only accepts outdated, broken encryption that current browsers refuse.",
    };
  }
  if (r.status !== "ok") {
    return {
      grade: null,
      reason: r.status_detail ?? `Scan status: ${r.status}`,
    };
  }
  const pq = r.pq.supported;
  const tls13 = versionSupported(r, "TLSv1.3");
  if (pq === null || tls13 === null) {
    return {
      grade: null,
      reason: "A key check couldn't be completed, so we won't guess a grade.",
    };
  }

  const cert = r.certificate;
  const certBad = cert.trusted === false || cert.hostname_match === false;
  if (certBad) {
    return {
      grade: "F",
      reason:
        "The security certificate isn't valid for this site, so browsers warn visitors.",
    };
  }

  const broken = brokenCrypto(r);
  if (broken.length) {
    return {
      grade: "F",
      reason: `The site still accepts broken encryption (${broken.join(", ")}), which attackers can exploit today.`,
    };
  }

  // Legacy TLS: only a confirmed "off" counts as off.
  const legacyOff = r.tls_versions.legacy_enabled === false;

  if (pq) {
    return legacyOff
      ? {
          grade: "A",
          reason:
            "Quantum-safe encryption is on, outdated versions are off, and the certificate is valid.",
        }
      : {
          grade: "B",
          reason:
            r.tls_versions.legacy_enabled === true
              ? "Quantum-safe encryption is on, but outdated TLS 1.0/1.1 is still accepted."
              : "Quantum-safe encryption is on, but we couldn't confirm outdated TLS 1.0/1.1 is off.",
        };
  }
  if (tls13) {
    return legacyOff
      ? {
          grade: "C",
          reason:
            "Modern encryption (TLS 1.3) is on, but quantum-safe encryption isn't offered yet.",
        }
      : {
          grade: "D",
          reason:
            "TLS 1.3 is on but quantum-safe encryption isn't, and outdated TLS 1.0/1.1 is still accepted.",
        };
  }
  return legacyOff
    ? {
        grade: "D",
        reason:
          "The site doesn't support TLS 1.3, which quantum-safe encryption requires.",
      }
    : {
        grade: "F",
        reason:
          "The site doesn't support TLS 1.3, and outdated TLS 1.0/1.1 is still accepted.",
      };
}

const BROKEN_FAMILIES = { null: "no-encryption ciphers", anon: "anonymous ciphers", export: "export ciphers", des: "DES" } as const;

/** Confirmed, practically exploitable weaknesses. Unknowns never count either way. */
export function brokenCrypto(r: ScanResult): string[] {
  const lc = (r as Partial<ScanResult>).legacy_crypto; // absent on results saved before this check
  if (!lc) return [];
  const out: string[] = lc.ssl3_supported === true ? ["SSL 3.0"] : [];
  for (const f of lc.families) {
    if (f.supported === true && f.family in BROKEN_FAMILIES) out.push(BROKEN_FAMILIES[f.family as keyof typeof BROKEN_FAMILIES]);
  }
  return out;
}

/** Any weak suite or SSL 3.0 accepted: on a no_tls server that's all it speaks. */
function weakOnly(r: ScanResult): boolean {
  const lc = (r as Partial<ScanResult>).legacy_crypto;
  return !!lc && (lc.ssl3_supported === true || lc.families.some((f) => f.supported === true));
}
