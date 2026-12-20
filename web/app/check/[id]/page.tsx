import type { Metadata } from "next";
import { PageLoading } from "@/components/states/page-loading";
import Link from "next/link";
import { Suspense } from "react";
import { GradeBadge } from "@/components/free-check/grade-badge";
import { ToneIcon } from "@/components/free-check/tone-icon";
import { buttonVariants } from "@/components/ui/button";
import { gradeRules } from "@/config/grading";
import { site } from "@/config/site";
import { gradeResult } from "@/lib/free-check/grade";
import { loadFreeCheck } from "@/lib/free-check/load";
import { headlineBullets, hostingNote } from "@/lib/free-check/summary";
import { type Finding, findings, severityCounts } from "@/lib/findings";
import { SeverityBadge } from "@/components/free-check/severity-badge";
import { AttackPaths } from "@/components/free-check/attack-paths";
import { SendToIt } from "@/components/free-check/send-to-it";
import { attackPaths } from "@/lib/attack-paths";
import { fixListText, mailtoBody } from "@/lib/fix-list";
import { publicSiteUrl } from "@/lib/urls";
import { cn } from "@/lib/utils";

// Results are private-ish links: keep them out of search engines.
export const metadata: Metadata = {
  title: "Your website check",
  robots: { index: false, follow: false },
};

const dateFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });

export default function CheckPage({ params }: PageProps<"/check/[id]">) {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12">
      <Suspense fallback={<PageLoading label="Loading your result…" />}>
        {params.then(({ id }) => (
          <Result id={id} />
        ))}
      </Suspense>
    </main>
  );
}

async function Result({ id }: { id: string }) {
  const check = await loadFreeCheck(id);

  if (check.state === "not_found") {
    return (
      <Message title="We couldn't find that result">
        The link may be mistyped. <Link href="/" className="underline">Run a new check</Link>.
      </Message>
    );
  }
  if (check.state === "expired") {
    return (
      <Message title="This result has expired">
        Free check results are kept for 30 days.{" "}
        <Link href="/" className="underline">Check {check.hostname} again</Link>.
      </Message>
    );
  }

  const r = check.result;
  const outcome = gradeResult(r);
  const rule = outcome.grade ? gradeRules.find((g) => g.grade === outcome.grade) : undefined;
  const found = findings(r);
  const hosting = hostingNote(r);
  // A server that only accepts broken encryption has status no_tls but real findings.
  const showFindings = r.status === "ok" || found.issues.length > 0;
  const paths = attackPaths(found.issues);
  const resultUrl = publicSiteUrl(`/check/${check.id}`);
  const fixText = found.issues.length
    ? fixListText({ hostname: check.hostname, checkedAt: r.checked_at, issues: found.issues, resultUrl, siteName: site.name })
    : "";

  return (
    <div className="space-y-10">
      <header className="space-y-1">
        <p className="text-sm text-muted-foreground">Website check</p>
        <h1 className="text-3xl font-semibold tracking-tight break-all">{check.hostname}</h1>
        <p className="text-sm text-muted-foreground">
          Checked {dateFmt.format(new Date(r.checked_at))}
        </p>
      </header>

      {outcome.grade && rule ? (
        <section aria-labelledby="grade-heading" className="flex items-center gap-6">
          <GradeBadge grade={outcome.grade} />
          <div>
            <h2 id="grade-heading" className="text-xl font-semibold">{rule.meaning}</h2>
            <p className="mt-1 text-muted-foreground">
              {outcome.reason}{" "}
              <Link href="/how-we-score" className="underline">How we grade</Link>
            </p>
          </div>
        </section>
      ) : (
        <section className="rounded-xl border p-6">
          <h2 className="text-xl font-semibold">No grade for this site</h2>
          <p className="mt-2 text-muted-foreground">{friendlyNoGrade(r.status, outcome.reason)}</p>
        </section>
      )}

      {r.status === "ok" && (
        <section aria-labelledby="key-heading">
          <h2 id="key-heading" className="sr-only">Key points</h2>
          <ul className="space-y-4">
            {headlineBullets(r).map((b) => (
              <li key={b.text} className="flex gap-3">
                <ToneIcon tone={b.tone} />
                <span>{b.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {showFindings && (
        <section aria-labelledby="issues-heading" className="space-y-4">
          <div>
            <h2 id="issues-heading" className="text-xl font-semibold">What we found</h2>
            <p className="mt-1 text-muted-foreground">{issueSummary(found.issues)}</p>
          </div>
          <p className="text-xs text-muted-foreground">
            We checked how this site sets up secure connections, from the outside, the same way a
            browser does. This isn&apos;t a scan for software bugs, malware or open ports.
          </p>
        </section>
      )}

      {showFindings && <AttackPaths paths={paths} />}

      {showFindings && (
        <>
          {found.issues.length > 0 && (
            <section aria-labelledby="fix-heading" className="space-y-4">
              <h2 id="fix-heading" className="sr-only">Details and how to fix each issue</h2>
              {found.issues.map((i) => (
                <article key={i.id} className="space-y-2 rounded-xl border p-5">
                  <div className="flex items-start gap-3">
                    <SeverityBadge severity={i.severity} />
                    <h3 className="font-medium">{i.title}</h3>
                  </div>
                  <p className="text-muted-foreground">{i.explanation}</p>
                  <p>
                    <span className="font-medium">What to do: </span>
                    {i.fix}
                  </p>
                  <details className="text-sm">
                    <summary className="cursor-pointer text-muted-foreground">Technical details for IT staff</summary>
                    <p className="mt-2 font-mono text-xs break-words">{i.evidence}</p>
                    {i.references && (
                      <p className="mt-1 text-xs text-muted-foreground">References: {i.references.join(", ")}</p>
                    )}
                  </details>
                </article>
              ))}
            </section>
          )}

          {found.issues.length > 0 && (
            <SendToIt
              text={fixText}
              mailBody={mailtoBody(fixText, resultUrl)}
              subject={`Security fixes for ${check.hostname}`}
              count={found.issues.length}
            />
          )}

          <section aria-labelledby="who-heading" className="rounded-xl border p-5">
            <h2 id="who-heading" className="font-medium">Who controls these settings</h2>
            <p className="mt-1 text-muted-foreground">{hosting.body}</p>
            {hosting.details && (
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer text-muted-foreground">How we can tell</summary>
                <p className="mt-2 font-mono text-xs break-words">{hosting.details}</p>
              </details>
            )}
          </section>

          {found.passed.length > 0 && (
            <section aria-labelledby="passed-heading">
              <h2 id="passed-heading" className="font-medium">What passed</h2>
              <ul className="mt-2 space-y-2">
                {found.passed.map((p) => (
                  <li key={p} className="flex gap-3 text-sm">
                    <ToneIcon tone="good" />
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {found.notChecked.length > 0 && (
            <section aria-labelledby="unchecked-heading">
              <h2 id="unchecked-heading" className="font-medium">What we couldn&apos;t check</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                These checks didn&apos;t get a clear answer, so we don&apos;t count them either way.
              </p>
              <ul className="mt-2 space-y-2">
                {found.notChecked.map((n) => (
                  <li key={n} className="flex gap-3 text-sm">
                    <ToneIcon tone="unknown" />
                    <span>{n}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <section className="flex flex-col items-start gap-4 rounded-xl bg-primary p-6 text-primary-foreground sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-semibold">This checked 1 site.</h2>
          <p className="opacity-80">
            Most organizations have 10 to 50, plus email, VPN and vendors. Get a full audit, also free.
          </p>
        </div>
        <a href={`/request-audit?site=${encodeURIComponent(check.hostname)}`} className={cn(buttonVariants({ variant: "secondary" }), "h-10 px-5")}>
          Get a free audit
        </a>
      </section>

      <footer className="space-y-1 text-xs text-muted-foreground">
        <p>
          This result is available until {dateFmt.format(new Date(check.expiresAt))}. It reflects
          what a browser sees at {r.connected_ip ?? "the site"} at the time of the check.
        </p>
        <p>
          Scanner {r.scanner_version}, {r.openssl_version.split(" (")[0]}. {site.disclaimer}
        </p>
      </footer>
    </div>
  );
}

function issueSummary(issues: Finding[]): string {
  if (!issues.length) return "No issues found in the checks we ran.";
  const c = severityCounts(issues);
  const parts = (["high", "medium", "low"] as const).filter((k) => c[k]).map((k) => `${c[k]} ${k}`);
  return `${issues.length} ${issues.length === 1 ? "issue" : "issues"}: ${parts.join(", ")} severity.`;
}

function friendlyNoGrade(status: string, reason: string): string {
  switch (status) {
    case "unreachable":
      return "We couldn't connect to this website. It may be offline, or the address may be wrong. We don't grade sites we can't reach.";
    case "blocked":
      return "This address points to a private network, so we didn't check it.";
    case "no_tls":
      return "The site answered, but not with a secure (HTTPS) connection.";
    default:
      return reason;
  }
}

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="text-muted-foreground">{children}</p>
    </div>
  );
}
