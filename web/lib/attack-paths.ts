// "How an attacker would most likely try": turn findings into the realistic attack
// scenarios they enable, ranked by how practical each one is for an attacker.
//
// Written for defenders: what the attack needs, what it could get, and which fix
// stops it. No step-by-step instructions or tool names. Ranking reflects how much
// access and effort each scenario takes, which is not the same as severity: a
// "high" finding that only matters to 15-year-old devices can be less likely than
// a "low" one that every passer-by on café Wi-Fi could use.
import type { Finding, Severity } from "@/lib/findings";

export type Likelihood = "more_likely" | "possible" | "less_likely" | "long_term";

export const LIKELIHOOD_LABEL: Record<Likelihood, string> = {
  more_likely: "More likely",
  possible: "Possible",
  less_likely: "Less likely",
  long_term: "Long-term",
};

export type AttackPath = {
  key: string;
  likelihood: Likelihood;
  title: string;
  how: string;
  needs: string;
  gets: string;
  /** Titles of the findings this scenario relies on; fixing them stops it. */
  blockedBy: string[];
};

type Scenario = Omit<AttackPath, "blockedBy"> & { findings: string[] };

const SCENARIOS: Scenario[] = [
  {
    key: "impersonation",
    findings: ["cert-expired", "cert-untrusted", "cert-name-mismatch"],
    likelihood: "more_likely",
    title: "Pretending to be your site on public Wi-Fi",
    how:
      "Your real site already shows visitors a certificate warning, so people learn to click past it. Someone on the same network as a visitor (café, library or hotel Wi-Fi) can put a fake copy of your site in the way, and the warning it triggers looks exactly like the one visitors are used to.",
    needs: "Being on the same network as a visitor, with freely available tools.",
    gets: "Anything typed into the site on that visit: passwords, form entries and personal details.",
  },
  {
    key: "downgrade-to-http",
    findings: ["no-hsts", "short-hsts"],
    likelihood: "possible",
    title: "Quietly keeping a visitor on an unencrypted connection",
    how:
      "When someone types your address without \"https\", their browser first asks for the unencrypted version. An attacker on the same network can answer that first request and keep the visitor on an unencrypted copy of your site, with no warning shown.",
    needs: "Being on the same network as a visitor.",
    gets: "Logins and form entries sent during that visit.",
  },
  {
    key: "known-bugs",
    findings: ["server-version"],
    likelihood: "possible",
    title: "Matching your server's version against known bugs",
    how:
      "Automated tools constantly scan the internet for servers that announce their software version, then try known attacks against versions with published flaws. Whether this matters depends on whether your version is up to date, which this check doesn't test.",
    needs: "Nothing but an internet connection; this is usually automated.",
    gets: "If the version has an unpatched flaw, possibly control of the web server and its data.",
  },
  {
    key: "broken-encryption",
    findings: ["weak-only", "ssl3", "cipher-null", "cipher-anon", "cipher-export", "cipher-des"],
    likelihood: "less_likely",
    title: "Pushing a connection onto broken encryption",
    how:
      "Your server still agrees to encryption settings that are known to be broken. Current browsers refuse them, so the risk falls on older devices, scripts and connected systems that still talk to your server. An attacker in the middle of such a connection could steer it onto those settings and read or alter it.",
    needs: "Being on the network path of an older device or system that connects to your site.",
    gets: "The contents of those connections, sometimes including passwords.",
  },
  {
    key: "forged-certificate",
    findings: ["cert-weak-key", "cert-weak-signature"],
    likelihood: "less_likely",
    title: "Forging a certificate for your site",
    how:
      "Your certificate uses a key or signature method that's considered breakable. With enough computing power, an attacker could produce a certificate that browsers accept as yours, making an impostor site look completely genuine.",
    needs: "Significant computing resources, plus a way to sit between visitors and your site.",
    gets: "A convincing impostor of your site with no browser warning.",
  },
  {
    key: "old-devices",
    findings: ["legacy-tls", "cipher-rc4", "cipher-3des"],
    likelihood: "less_likely",
    title: "Targeting older devices that still use weak settings",
    how:
      "These settings are only used when the other side is old software. An attacker would need to be in the middle of such a connection and, for most of these weaknesses, capture a very large amount of traffic before learning anything.",
    needs: "Being on the network path of an older device, for a long time.",
    gets: "Small parts of the traffic from those older connections.",
  },
  {
    key: "harvest-now",
    findings: ["no-pq", "no-tls13"],
    likelihood: "long_term",
    title: "Recording traffic now to decrypt it later",
    how:
      "Someone with access to internet traffic at scale records encrypted connections to your site and stores them. Once quantum computers are powerful enough, they decrypt the recordings. Nothing happens to you today, which is why it's easy to put off.",
    needs: "Large-scale access to internet traffic (a well-funded group or government) and, later, a large quantum computer.",
    gets: "Anything sent to your site today that's still sensitive years from now, such as student, health or legal records.",
  },
];

const LIKELIHOOD_ORDER: Record<Likelihood, number> = { more_likely: 0, possible: 1, less_likely: 2, long_term: 3 };
const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

/** The scenarios these findings enable, most practical first. Unmapped findings add none. */
export function attackPaths(issues: Finding[]): AttackPath[] {
  const byId = new Map(issues.map((i) => [i.id, i]));
  const paths = SCENARIOS.flatMap((s) => {
    const matched = s.findings.map((id) => byId.get(id)).filter((f): f is Finding => !!f);
    if (!matched.length) return [];
    const worst = Math.min(...matched.map((f) => SEVERITY_ORDER[f.severity]));
    const path: AttackPath = {
      key: s.key, likelihood: s.likelihood, title: s.title, how: s.how, needs: s.needs, gets: s.gets,
      blockedBy: matched.map((f) => f.title),
    };
    return [{ path, worst }];
  });
  return paths
    .sort((a, b) => LIKELIHOOD_ORDER[a.path.likelihood] - LIKELIHOOD_ORDER[b.path.likelihood] || a.worst - b.worst)
    .map((p) => p.path);
}

/** Finding ids that have an attack scenario. Exported so tests can prove none is forgotten. */
export const MAPPED_FINDING_IDS = new Set(SCENARIOS.flatMap((s) => s.findings));
