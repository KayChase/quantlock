import Link from "next/link";
import type { ScoreResult } from "@/lib/assessment/score";

export function ScoreCard({ score, compact }: { score: ScoreResult; compact?: boolean }) {
  return (
    <section aria-labelledby="score-heading" className="rounded-xl border p-6">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <div>
          <h2 id="score-heading" className="text-sm font-medium text-muted-foreground">Readiness score</h2>
          {score.score === null ? (
            <p className="mt-1 text-2xl font-semibold">Not enough data</p>
          ) : (
            <p className="mt-1 text-5xl font-semibold tracking-tight">
              {score.score}<span className="text-xl text-muted-foreground"> / 100</span>
            </p>
          )}
        </div>
        {score.band && <p className="pb-1 text-lg font-medium">{score.band}</p>}
        <Link href="/how-we-score#readiness-score" className="ml-auto pb-1 text-sm underline">How is this calculated?</Link>
      </div>
      {score.reason && <p className="mt-2 text-muted-foreground">{score.reason}</p>}
      {!compact && score.score !== null && (
        <dl className="mt-6 grid gap-3 sm:grid-cols-2">
          {score.components.map((c) => (
            <div key={c.key}>
              <dt className="flex justify-between text-sm">
                <span>{c.label}</span>
                <span className="text-muted-foreground">{c.value === null ? "not counted" : `${Math.round(c.value)}%`}</span>
              </dt>
              <dd>
                <div className="mt-1 h-2 rounded-full bg-muted" role="presentation">
                  {c.value !== null && <div className="h-2 rounded-full bg-primary" style={{ width: `${c.value}%` }} />}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{c.detail}</p>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {!compact && score.score !== null && score.urgency.multiplier > 1 && (
        <p className="mt-4 text-sm text-muted-foreground">Urgency ×{score.urgency.multiplier}: {score.urgency.reason}</p>
      )}
    </section>
  );
}
