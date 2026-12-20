// Regulatory and standards milestones shown in reports. NEVER hard-code dates in the UI:
// edit here, keep the source link, and update `lastVerified` when you re-check a source.
// `status: "draft"` entries are labeled as draft wherever they appear.
//
// Deliberately NOT included yet: NSA CNSA 2.0 milestones. Its FAQ PDF could not be
// fetched for verification on 2026-11-17 (media.defense.gov blocks automated access).
// Read https://media.defense.gov/2022/Sep/07/2003071836/-1/-1/0/CSI_CNSA_2.0_FAQ_.PDF in a
// browser and add the categories that matter to your clients, with lastVerified set.

export type Milestone = {
  date: string;        // ISO date or year, e.g. "2024-08" or "2030"
  year: number;        // for ordering and the timeline graphic
  title: string;
  body: string;        // plain English: what it means for a school, town or practice
  appliesTo: string;
  status: "final" | "draft";
  source: { label: string; url: string };
  lastVerified: string; // ISO date the source was last checked
};

const NIST_NEWS_2026 = {
  label: "NIST news release, Oct 27 2026",
  url: "https://www.nist.gov/news-events/news/2026/10/nist-report-provides-guidelines-transition-post-quantum-cryptography",
};

export const milestones: Milestone[] = [
  {
    date: "2024-08", year: 2024, status: "final", lastVerified: "2026-11-17",
    title: "Quantum-safe standards published",
    body: "NIST finalized the replacement encryption standards (FIPS 203, 204 and 205). Vendors now have a fixed target to build to.",
    appliesTo: "Everyone (sets the standard vendors adopt)",
    source: NIST_NEWS_2026,
  },
  {
    date: "2026-10", year: 2026, status: "final", lastVerified: "2026-11-17",
    title: "NIST transition plan finalized (NIST IR 8547)",
    body: "NIST's official roadmap for retiring today's quantum-vulnerable encryption. It is written for federal agencies but used as the reference by industry.",
    appliesTo: "Federal agencies; a reference for everyone else",
    source: { label: "NIST IR 8547 (final)", url: "https://csrc.nist.gov/pubs/ir/8547/final" },
  },
  {
    date: "2030", year: 2030, status: "final", lastVerified: "2026-11-17",
    title: "Federal high-value systems: quantum-safe key exchange",
    body: "Executive Order 14412 requires federal high-value assets and high-impact systems to move to quantum-safe key establishment by 2030. Organizations that contract with federal agencies should expect the requirement to flow down.",
    appliesTo: "Federal systems and, through contracts, their vendors",
    source: NIST_NEWS_2026,
  },
  {
    date: "2031", year: 2031, status: "final", lastVerified: "2026-11-17",
    title: "Federal high-value systems: quantum-safe signatures",
    body: "The same order sets 2031 for quantum-safe digital signatures (certificates and code signing) on those systems.",
    appliesTo: "Federal systems and, through contracts, their vendors",
    source: NIST_NEWS_2026,
  },
  {
    date: "2035", year: 2035, status: "final", lastVerified: "2026-11-17",
    title: "Federal target to complete the migration",
    body: "National Security Memorandum 10 set 2035 as the goal for completing the move to quantum-safe encryption across federal systems.",
    appliesTo: "Federal systems",
    source: NIST_NEWS_2026,
  },
];
