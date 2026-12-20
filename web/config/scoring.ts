// Readiness score configuration. Every number that affects a client's score lives
// here, and /how-we-score renders this file, so the page and the math can't drift.
// Change WEIGHTS_VERSION whenever you change anything below: old scores keep the
// version they were computed with.

export const WEIGHTS_VERSION = "2026-11-17.1";

export type ComponentKey = "pq" | "tls13" | "legacy" | "email" | "completeness";

export const components: { key: ComponentKey; label: string; weight: number; explain: string }[] = [
  { key: "pq", label: "Quantum-safe websites", weight: 40,
    explain: "Share of reachable websites that accept hybrid post-quantum key exchange (ML-KEM). The main protection against \"harvest now, decrypt later\"." },
  { key: "tls13", label: "Modern encryption (TLS 1.3)", weight: 20,
    explain: "Share of reachable websites that support TLS 1.3, which quantum-safe key exchange requires." },
  { key: "legacy", label: "Old versions turned off", weight: 15,
    explain: "Share of reachable websites where TLS 1.0 and 1.1 are confirmed off. \"Couldn't confirm\" counts as on." },
  { key: "email", label: "Email servers", weight: 15,
    explain: "Average across reachable mail servers: quantum-safe = 100%, TLS 1.3 only = 60%, older TLS = 30%, no encryption = 0%. Left out (and the other weights scaled up) if you have no mail servers." },
  { key: "completeness", label: "What we know", weight: 10,
    explain: "Unreachable or unchecked systems and \"I don't know\" or unanswered questions count as gaps, never as passes." },
];

export const emailCredit = { pq: 1, tls13: 0.6, tls: 0.3, none: 0 } as const;

// Urgency: how much the gaps matter, based on what data you hold and for how long.
// score = 100 − (100 − base) × multiplier, so it only ever makes gaps count MORE.
export const urgency = {
  none: { multiplier: 1.0, reason: "No sensitive data reported." },
  short: { multiplier: 1.0, reason: "Sensitive data must stay private for under 2 years." },
  medium: { multiplier: 1.15, reason: "Sensitive data must stay private for 2 to 10 years." },
  long: { multiplier: 1.3, reason: "Sensitive data must stay private for 10+ years: today's recorded traffic could still matter when quantum computers arrive." },
  unknownData: { multiplier: 1.15, reason: "We don't know yet what sensitive data you hold, so we assume some." },
  unknownRetention: { multiplier: 1.3, reason: "You hold sensitive data but we don't know how long it must stay private, so we assume the longest period." },
} as const;

export const bands = [
  { min: 80, label: "On track" },
  { min: 60, label: "Making progress" },
  { min: 40, label: "Behind" },
  { min: 0, label: "At risk" },
] as const;
