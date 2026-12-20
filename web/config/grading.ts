// Free-check letter grade rules. Shown verbatim on /how-we-score, so the page and
// the code can't disagree. The full audit score (Phase 4) is separate and richer.
export type Grade = "A" | "B" | "C" | "D" | "F";

export const gradeRules: { grade: Grade; meaning: string; rule: string }[] = [
  {
    grade: "A",
    meaning: "Quantum-safe and modern",
    rule: "Quantum-safe key exchange is on, outdated TLS 1.0/1.1 is off, and the certificate is valid.",
  },
  {
    grade: "B",
    meaning: "Quantum-safe, with old settings left on",
    rule: "Quantum-safe key exchange is on, but TLS 1.0/1.1 is still accepted (or couldn't be confirmed off).",
  },
  {
    grade: "C",
    meaning: "Modern, but not quantum-safe yet",
    rule: "TLS 1.3 is on and TLS 1.0/1.1 is off, but quantum-safe key exchange is not offered.",
  },
  {
    grade: "D",
    meaning: "Behind on current standards",
    rule: "Either TLS 1.3 without quantum-safe key exchange and with TLS 1.0/1.1 still on, or no TLS 1.3 at all.",
  },
  {
    grade: "F",
    meaning: "Needs attention now",
    rule: "The certificate is invalid, expired or for the wrong name; the site accepts broken encryption (SSL 3.0, or no-encryption, anonymous, export or DES ciphers) or only weak encryption such as RC4; or it has no TLS 1.3 and still accepts TLS 1.0/1.1.",
  },
];

export const ungradedExplanation =
  "If the site can't be reached, or a key check couldn't be completed, we don't give a grade. We never guess.";
