import { type AttackPath, type Likelihood, LIKELIHOOD_LABEL } from "@/lib/attack-paths";
import { cn } from "@/lib/utils";

// Label plus color, so likelihood never depends on color alone.
const badgeCls: Record<Likelihood, string> = {
  more_likely: "bg-red-500/20 text-red-200",
  possible: "bg-amber-500/20 text-amber-200",
  less_likely: "bg-blue-500/20 text-blue-200",
  long_term: "bg-violet-500/20 text-violet-200",
};

export function AttackPaths({ paths }: { paths: AttackPath[] }) {
  return (
    <section aria-labelledby="attack-heading" className="space-y-4">
      <div>
        <h2 id="attack-heading" className="text-xl font-semibold">How an attacker would most likely try</h2>
        <p className="mt-1 text-muted-foreground">
          {paths.length
            ? "Based only on what we found from outside, most practical first. Fixing the listed issues closes each path."
            : "Nothing we can see from outside gives an attacker an easy way in through your secure connections."}
        </p>
      </div>
      {paths.length > 0 && (
        <ol className="space-y-3">
          {paths.map((p, n) => (
            <li key={p.key} className="space-y-3 rounded-xl border bg-card/60 p-5">
              <div className="flex flex-wrap items-center gap-3">
                <span aria-hidden className="text-sm text-muted-foreground">{n + 1}.</span>
                <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", badgeCls[p.likelihood])}>
                  {LIKELIHOOD_LABEL[p.likelihood]}
                </span>
                <h3 className="font-medium">{p.title}</h3>
              </div>
              <p className="text-muted-foreground">{p.how}</p>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="font-medium">What they&apos;d need</dt>
                  <dd className="text-muted-foreground">{p.needs}</dd>
                </div>
                <div>
                  <dt className="font-medium">What they could get</dt>
                  <dd className="text-muted-foreground">{p.gets}</dd>
                </div>
              </dl>
              <p className="text-sm">
                <span className="font-medium">What stops it: </span>
                <span className="text-muted-foreground">fixing &ldquo;{p.blockedBy.join("” and “")}&rdquo;.</span>
              </p>
            </li>
          ))}
        </ol>
      )}
      <div className="rounded-xl border border-dashed p-5 text-sm">
        <p className="font-medium">What this check can&apos;t see</p>
        <p className="mt-1 text-muted-foreground">
          Most break-ins at small organizations don&apos;t start with encryption settings. They start
          with phishing emails, stolen or reused passwords, and out-of-date software or plugins.
          This check doesn&apos;t test any of those. A full audit&apos;s questionnaire covers several of them.
        </p>
      </div>
    </section>
  );
}
