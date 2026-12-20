/* AUTO-GENERATED from shared/schema/scanner.schema.json. Do not edit. Run `npm run gen:types`. */

export interface ScannerSchema {
  [k: string]: unknown;
}
/**
 * This interface was referenced by `ScannerSchema`'s JSON-Schema
 * via the `definition` "CertInfo".
 */
export interface CertInfo {
  curve: string | null;
  days_until_expiry: number;
  issuer: string;
  key_size: number | null;
  key_type: "RSA" | "EC" | "Ed25519" | "Ed448" | "DSA" | "other";
  not_after: string;
  not_before: string;
  /**
   * Key algorithm can be broken by a large quantum computer (Shor)
   */
  quantum_vulnerable: boolean;
  sans: string[];
  self_signed: boolean;
  serial_hex: string;
  sha256_fingerprint: string;
  signature_algorithm: string;
  subject: string;
}
/**
 * This interface was referenced by `ScannerSchema`'s JSON-Schema
 * via the `definition` "CertificateCheck".
 */
export interface CertificateCheck {
  /**
   * Leaf first, as served
   */
  chain: CertInfo[];
  error: string | null;
  evidence_id: string | null;
  hostname_match: boolean | null;
  leaf: CertInfo | null;
  state: "completed" | "not_checked" | "error";
  trusted: boolean | null;
  verify_code: number | null;
  verify_message: string | null;
}
/**
 * This interface was referenced by `ScannerSchema`'s JSON-Schema
 * via the `definition` "CipherSuite".
 */
export interface CipherSuite {
  name: string;
  weaknesses: ("insecure" | "no_forward_secrecy" | "cbc_mode")[];
}
/**
 * This interface was referenced by `ScannerSchema`'s JSON-Schema
 * via the `definition` "CipherSuitesCheck".
 */
export interface CipherSuitesCheck {
  /**
   * False if enumeration stopped at the probe cap
   */
  complete: boolean | null;
  error: string | null;
  evidence_ids: string[];
  has_insecure: boolean | null;
  state: "completed" | "not_checked" | "error";
  /**
   * In the order discovered
   */
  tls12: CipherSuite[];
}
/**
 * This interface was referenced by `ScannerSchema`'s JSON-Schema
 * via the `definition` "DefaultHandshakeCheck".
 */
export interface DefaultHandshakeCheck {
  cipher: string | null;
  error: string | null;
  evidence_id: string | null;
  negotiated_group: string | null;
  offered_groups: string[];
  pq_negotiated: boolean | null;
  protocol: ("TLSv1.0" | "TLSv1.1" | "TLSv1.2" | "TLSv1.3") | null;
  state: "completed" | "not_checked" | "error";
}
/**
 * This interface was referenced by `ScannerSchema`'s JSON-Schema
 * via the `definition` "Evidence".
 */
export interface Evidence {
  check: string;
  command: string;
  duration_ms: number;
  exit_code: number | null;
  id: string;
  /**
   * Raw tool output, possibly truncated
   */
  output: string;
  truncated: boolean;
}
/**
 * This interface was referenced by `ScannerSchema`'s JSON-Schema
 * via the `definition` "HTTPCheck".
 */
export interface HTTPCheck {
  error: string | null;
  evidence_id: string | null;
  /**
   * Raw Strict-Transport-Security value
   */
  hsts: string | null;
  hsts_include_subdomains: boolean | null;
  hsts_max_age: number | null;
  hsts_preload: boolean | null;
  location: string | null;
  server_header: string | null;
  state: "completed" | "not_checked" | "error";
  status_code: number | null;
}
/**
 * This interface was referenced by `ScannerSchema`'s JSON-Schema
 * via the `definition` "HealthResponse".
 */
export interface HealthResponse {
  openssl_meets_minimum: boolean;
  /**
   * Full `openssl version` output
   */
  openssl_version: string;
  /**
   * PQ hybrid groups proven by a loopback handshake at startup
   */
  pq_groups_available: string[];
  scanner_version: string;
  status: "ok" | "degraded";
}
/**
 * This interface was referenced by `ScannerSchema`'s JSON-Schema
 * via the `definition` "HostingCheck".
 */
export interface HostingCheck {
  error: string | null;
  /**
   * Best guess, or None if unknown
   */
  provider: string | null;
  signals: HostingSignal[];
  state: "completed" | "not_checked" | "error";
}
/**
 * This interface was referenced by `ScannerSchema`'s JSON-Schema
 * via the `definition` "HostingSignal".
 */
export interface HostingSignal {
  detail: string;
  provider: string;
  source: "cname" | "header" | "ptr" | "mx";
}
/**
 * Weak ciphers and SSL 3.0, probed with raw ClientHellos (see checks/rawhello.py)
 * because our OpenSSL can't offer them.
 *
 * This interface was referenced by `ScannerSchema`'s JSON-Schema
 * via the `definition` "LegacyCryptoCheck".
 */
export interface LegacyCryptoCheck {
  error: string | null;
  evidence_ids: string[];
  families: WeakCipherFamily[];
  ssl3_supported: boolean | null;
  state: "completed" | "not_checked" | "error";
}
/**
 * This interface was referenced by `ScannerSchema`'s JSON-Schema
 * via the `definition` "WeakCipherFamily".
 */
export interface WeakCipherFamily {
  /**
   * IANA names the server agreed to
   */
  accepted: string[];
  family: "rc4" | "3des" | "des" | "export" | "null" | "anon";
  offered: string[];
  /**
   * None if the probes couldn't reach a conclusion
   */
  supported: boolean | null;
}
/**
 * This interface was referenced by `ScannerSchema`'s JSON-Schema
 * via the `definition` "PQCheck".
 */
export interface PQCheck {
  error: string | null;
  groups: PQGroupResult[];
  state: "completed" | "not_checked" | "error";
  /**
   * True if any PQ hybrid group was accepted; None if inconclusive
   */
  supported: boolean | null;
}
/**
 * This interface was referenced by `ScannerSchema`'s JSON-Schema
 * via the `definition` "PQGroupResult".
 */
export interface PQGroupResult {
  evidence_id: string | null;
  group: string;
  outcome: "accepted" | "rejected" | "connection_failed" | "local_error";
  supported: boolean | null;
}
/**
 * This interface was referenced by `ScannerSchema`'s JSON-Schema
 * via the `definition` "ScanRequest".
 */
export interface ScanRequest {
  hostname: string;
  port: number;
  /**
   * quick skips TLS 1.2 cipher enumeration (used by the public free check)
   */
  profile: "quick" | "full";
  /**
   * smtp = STARTTLS on a mail server (normally port 25)
   */
  protocol: "https" | "smtp";
}
/**
 * This interface was referenced by `ScannerSchema`'s JSON-Schema
 * via the `definition` "ScanResult".
 */
export interface ScanResult {
  certificate: CertificateCheck;
  checked_at: string;
  cipher_suites: CipherSuitesCheck;
  cname_chain: string[];
  connected_ip: string | null;
  default_handshake: DefaultHandshakeCheck;
  duration_ms: number;
  evidence: Evidence[];
  hosting: HostingCheck;
  hostname: string;
  http: HTTPCheck;
  legacy_crypto: LegacyCryptoCheck;
  openssl_version: string;
  port: number;
  posture: "pq_ready" | "tls13_no_pq" | "legacy" | "unreachable" | "not_checked";
  pq: PQCheck;
  protocol: "https" | "smtp";
  resolved_ips: string[];
  scanner_version: string;
  schema_version: string;
  status: "ok" | "unreachable" | "blocked" | "invalid" | "no_tls" | "error";
  status_detail: string | null;
  tls_versions: TLSVersionsCheck;
}
/**
 * This interface was referenced by `ScannerSchema`'s JSON-Schema
 * via the `definition` "TLSVersionsCheck".
 */
export interface TLSVersionsCheck {
  error: string | null;
  /**
   * TLS 1.0 or 1.1 accepted by the server
   */
  legacy_enabled: boolean | null;
  results: TLSVersionResult[];
  state: "completed" | "not_checked" | "error";
}
/**
 * This interface was referenced by `ScannerSchema`'s JSON-Schema
 * via the `definition` "TLSVersionResult".
 */
export interface TLSVersionResult {
  cipher: string | null;
  evidence_id: string | null;
  outcome: "accepted" | "rejected" | "connection_failed" | "local_error";
  /**
   * None when the probe was inconclusive
   */
  supported: boolean | null;
  version: "TLSv1.0" | "TLSv1.1" | "TLSv1.2" | "TLSv1.3";
}
