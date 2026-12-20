import type { Metadata } from "next";
import { GradeBadge } from "@/components/free-check/grade-badge";
import { ProsePage } from "@/components/site/prose-page";
import { gradeRules, ungradedExplanation } from "@/config/grading";
import { WEIGHTS_VERSION, bands, components, urgency } from "@/config/scoring";

export const metadata: Metadata = {
  title: "How we score",
  description: "Exactly how the free website check grades quantum readiness, and what we check.",
};

export default function HowWeScore() {
  return (
    <ProsePage
      title="How we score"
      intro="Every grade comes from rules you can read here. The same rules run in our code."
    >
      <h2>The free website check</h2>
      <p>
        We connect to your website the way a browser does and record what your server offers. We
        never log in, try passwords, or test for vulnerabilities.
      </p>
      <div className="space-y-4">
        {gradeRules.map((g) => (
          <div key={g.grade} className="flex items-center gap-4">
            <GradeBadge grade={g.grade} className="size-12 rounded-lg text-2xl" />
            <div>
              <p className="font-medium text-foreground">{g.meaning}</p>
              <p className="text-sm">{g.rule}</p>
            </div>
          </div>
        ))}
      </div>
      <p>{ungradedExplanation}</p>

      <h2>What we check</h2>
      <ul>
        <li>
          <strong>Quantum-safe key exchange:</strong> whether your server accepts hybrid
          post-quantum key exchange (ML-KEM, standardized by NIST as FIPS 203). This protects
          against traffic being recorded now and decrypted later.
        </li>
        <li>
          <strong>Security standard versions:</strong> TLS 1.3 is required for quantum-safe key
          exchange. TLS 1.0 and 1.1 are outdated and should be off.
        </li>
        <li>
          <strong>Certificate:</strong> whether browsers trust it, whether it matches your site,
          and when it expires.
        </li>
        <li>
          <strong>Hosting:</strong> who appears to serve your site, so we can tell you who to ask.
        </li>
      </ul>

      <h2 id="readiness-score">The full readiness score (0 to 100)</h2>
      <p>
        A full audit scores all of your websites, your email servers and a short questionnaire.
        It has two steps: a <strong>base score</strong> from five parts, then an <strong>urgency</strong> adjustment
        based on what data you hold and for how long.
      </p>

      <h3 className="mt-6 font-medium text-foreground">Step 1: the base score</h3>
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left"><tr><th className="px-3 py-2 font-medium">Part</th><th className="px-3 py-2 font-medium">Weight</th><th className="px-3 py-2 font-medium">How it&apos;s measured</th></tr></thead>
          <tbody className="divide-y">
            {components.map((c) => (
              <tr key={c.key} className="align-top"><td className="px-3 py-2 font-medium text-foreground">{c.label}</td><td className="px-3 py-2 tabular-nums">{c.weight}%</td><td className="px-3 py-2">{c.explain}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Each part is a percentage. The base score is their weighted average. If a part can&apos;t be measured (for
        example, you have no mail servers), it&apos;s left out and the remaining weights are scaled up so they still add to 100%.
      </p>

      <h3 className="mt-6 font-medium text-foreground">Step 2: urgency</h3>
      <p>
        <code className="rounded bg-muted px-1.5 py-0.5 text-foreground">score = 100 − (100 − base) × urgency</code>. Urgency
        can only make your gaps count more. A perfect base score stays 100.
      </p>
      <ul>
        {Object.values(urgency).map((u) => <li key={u.reason}>×{u.multiplier.toFixed(2)}: {u.reason}</li>)}
      </ul>

      <h3 className="mt-6 font-medium text-foreground">What the number means</h3>
      <ul>
        {bands.map((b, i) => <li key={b.label}><strong className="text-foreground">{b.label}</strong>: {b.min}{i === 0 ? " and above" : `–${bands[i - 1].min - 1}`}</li>)}
      </ul>

      <h3 className="mt-6 font-medium text-foreground">Rules we never bend</h3>
      <ul>
        <li>Anything we couldn&apos;t check, couldn&apos;t reach, or that you answered &quot;I don&apos;t know&quot; counts as a gap, never as a pass.</li>
        <li>If none of your systems can be reached, there is no score. We show &quot;Not enough data&quot; instead of guessing.</li>
        <li>A check that couldn&apos;t reach a conclusion counts as &quot;not yet&quot;, not &quot;yes&quot;.</li>
      </ul>

      <h3 className="mt-6 font-medium text-foreground">Worked example</h3>
      <p>
        Five websites (one unreachable) and one mail server; all questions answered; no sensitive data. Of the four
        reachable sites, 2 are quantum-safe (50%), 3 have TLS 1.3 (75%) and 3 have old versions off (75%). The mail server
        has TLS 1.3 but isn&apos;t quantum-safe (60%). One gap out of 15 items (6 systems + 9 questions) gives 93.3% for
        &quot;What we know&quot;.
      </p>
      <p>
        <code className="rounded bg-muted px-1.5 py-0.5 text-foreground">(50×40 + 75×20 + 75×15 + 60×15 + 93.3×10) ÷ 100 = 64.6</code>,
        urgency ×1.00, so the score is <strong className="text-foreground">65, &quot;Making progress&quot;</strong>. The same
        organization holding student records for 10+ years would score{" "}
        <code className="rounded bg-muted px-1.5 py-0.5 text-foreground">100 − 35.4 × 1.3 = 54</code>, &quot;Behind&quot;.
      </p>
      <p className="text-xs">Scoring version {WEIGHTS_VERSION}. Every saved score records the version it was calculated with.</p>
    </ProsePage>
  );
}
