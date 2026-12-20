// Builders for test ScanResults. Every field is explicit so tests read clearly.
import type { ScanResult, WeakCipherFamily } from "@/lib/types/scan";

const FAMILIES: WeakCipherFamily["family"][] = ["rc4", "3des", "des", "export", "null", "anon"];

type Opts = {
  status?: ScanResult["status"];
  pq?: boolean | null;
  tls13?: boolean | null;
  legacy?: boolean | null;
  trusted?: boolean | null;
  hostnameMatch?: boolean | null;
  daysLeft?: number;
  provider?: string | null;
  hsts?: string | null;
  /** Weak cipher families the server accepts, e.g. { "3des": ["TLS_RSA_WITH_3DES_EDE_CBC_SHA"] }. */
  weak?: Partial<Record<WeakCipherFamily["family"], string[]>>;
  /** Families whose probes got no answer. */
  weakUnknown?: WeakCipherFamily["family"][];
  ssl3?: boolean | null;
  /** Simulate a result stored before the weak-cipher check existed. */
  noLegacyCrypto?: boolean;
  server?: string | null;
};

export function makeResult(o: Opts = {}): ScanResult {
  const legacy = o.legacy === undefined ? false : o.legacy;
  const tls13 = o.tls13 === undefined ? true : o.tls13;
  const pq = o.pq === undefined ? true : o.pq;
  const days = o.daysLeft ?? 60;
  const notAfter = new Date(Date.now() + days * 86_400_000).toISOString();
  const v = (
    version: "TLSv1.0" | "TLSv1.1" | "TLSv1.2" | "TLSv1.3",
    supported: boolean | null,
  ) => ({
    version,
    supported,
    outcome:
      supported === null
        ? ("connection_failed" as const)
        : supported
          ? ("accepted" as const)
          : ("rejected" as const),
    cipher: null,
    evidence_id: null,
  });
  const result: ScanResult = {
    schema_version: "2",
    hostname: "example.org",
    port: 443,
    protocol: "https",
    status: o.status ?? "ok",
    status_detail: null,
    posture: "not_checked",
    resolved_ips: ["93.184.216.34"],
    connected_ip: "93.184.216.34",
    cname_chain: [],
    checked_at: new Date().toISOString(),
    duration_ms: 1000,
    scanner_version: "test",
    openssl_version: "OpenSSL 3.5.7",
    default_handshake: {
      state: "completed",
      error: null,
      offered_groups: [],
      protocol: "TLSv1.3",
      cipher: null,
      negotiated_group: pq ? "X25519MLKEM768" : "X25519",
      pq_negotiated: pq,
      evidence_id: null,
    },
    pq: {
      state: pq === null ? "error" : "completed",
      error: null,
      supported: pq,
      groups: [
        {
          group: "X25519MLKEM768",
          supported: pq,
          outcome: "accepted",
          evidence_id: null,
        },
      ],
    },
    tls_versions: {
      state: "completed",
      error: null,
      legacy_enabled: legacy,
      results: [
        v("TLSv1.0", legacy),
        v("TLSv1.1", legacy === null ? null : false),
        v("TLSv1.2", true),
        v("TLSv1.3", tls13),
      ],
    },
    certificate: {
      state: "completed",
      error: null,
      trusted: o.trusted === undefined ? true : o.trusted,
      verify_code: 0,
      verify_message: "ok",
      hostname_match: o.hostnameMatch === undefined ? true : o.hostnameMatch,
      evidence_id: null,
      chain: [],
      leaf: {
        subject: "CN=example.org",
        issuer: "CN=Test CA",
        serial_hex: "1",
        not_before: new Date().toISOString(),
        not_after: notAfter,
        days_until_expiry: days,
        key_type: "EC",
        key_size: 256,
        curve: "P-256",
        signature_algorithm: "ecdsa-with-sha256",
        sans: ["example.org"],
        self_signed: false,
        sha256_fingerprint: "00",
        quantum_vulnerable: true,
      },
    },
    cipher_suites: {
      state: "not_checked",
      error: null,
      tls12: [],
      complete: null,
      has_insecure: null,
      evidence_ids: [],
    },
    legacy_crypto: {
      state: o.weakUnknown?.length || o.ssl3 === null ? "error" : "completed",
      error: null,
      ssl3_supported: o.ssl3 === undefined ? false : o.ssl3,
      evidence_ids: [],
      families: FAMILIES.map((family) => {
        const accepted = o.weak?.[family] ?? [];
        return {
          family,
          supported: o.weakUnknown?.includes(family) ? null : accepted.length > 0,
          accepted,
          offered: [],
        };
      }),
    },
    http: {
      state: "completed",
      error: null,
      status_code: 200,
      location: null,
      server_header: o.server ?? null,
      hsts: o.hsts === undefined ? "max-age=31536000" : o.hsts,
      hsts_max_age: null,
      hsts_include_subdomains: null,
      hsts_preload: null,
      evidence_id: null,
    },
    hosting: {
      state: "completed",
      error: null,
      provider: o.provider ?? null,
      signals: [],
    },
    evidence: [],
  };
  if (o.noLegacyCrypto) delete (result as Partial<ScanResult>).legacy_crypto;
  return result;
}
