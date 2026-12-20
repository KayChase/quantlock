# Scoring methodology

There are two scores, and both are shown to clients exactly as computed:

| Score | Where | Source of truth |
|---|---|---|
| **Free-check letter grade** (A–F, one website) | `/check/<id>` | `web/config/grading.ts`, `web/lib/free-check/grade.ts` |
| **Readiness score** (0–100, whole organization) | Portal, admin, reports | `web/config/scoring.ts`, `web/lib/assessment/score.ts` |

The public page `/how-we-score` renders both config files directly, so the explanation can't
drift from the math. The page's worked example is pinned by a unit test (`score.test.ts`).

## Readiness score

**Step 1: base score.** This is the weighted average of five parts, each 0–100%:

| Part | Weight | Measures |
|---|---|---|
| Quantum-safe websites | 40 | reachable websites accepting a hybrid ML-KEM group |
| Modern encryption | 20 | reachable websites with TLS 1.3 |
| Old versions off | 15 | reachable websites with TLS 1.0/1.1 *confirmed* off |
| Email servers | 15 | average per reachable MX: PQ 100 / TLS 1.3 60 / older TLS 30 / plaintext 0 |
| What we know | 10 | 1 − gaps ÷ (systems + visible questions) |

A part with nothing to measure (e.g. no mail servers) is dropped, and the remaining weights are
rescaled to sum to 100.

**Step 2: urgency.** `score = 100 − (100 − base) × multiplier`:

| Situation | × |
|---|---|
| No sensitive data, or kept under 2 years | 1.00 |
| Sensitive data kept 2–10 years, or "don't know" what data | 1.15 |
| Sensitive data kept 10+ years, or retention unknown | 1.30 |

Urgency only amplifies gaps. A perfect base score stays 100.

**Bands:** 80+ On track · 60–79 Making progress · 40–59 Behind · under 40 At risk.

### Honesty rules (enforced by tests)

- Unreachable, unchecked or never-scanned systems, and unanswered or "I don't know" questions,
  are gaps. They're never passes.
- An inconclusive PQ check counts as "no". Unconfirmed legacy TLS counts as "on".
- If no system is reachable, there is **no score** ("Not enough data").
- The score always stays within 0–100. Improving a system never lowers it.

### Snapshots and history

`assessAndSnapshot(orgId)` computes the score and roadmap from the latest results and answers.
If the inputs changed (a hash of result IDs, targets, answers and `WEIGHTS_VERSION`), it saves
the roadmap and then a `scores` row. The score row is written **last**, so a failed snapshot is
retried on the next view. Each row keeps its `weights_version`.

**Change weights by editing `web/config/scoring.ts` and bumping `WEIGHTS_VERSION`.** Old
scores keep their version, and the next view of each org records a new history point.

## Roadmap

`web/lib/assessment/roadmap.ts` turns results and answers into grouped items: one per problem
and per responsible party (hosting provider proven by headers/CNAME, IT company, or you).
Priorities are **Fix now**, **Plan this year**, **Ask your vendor** and **Monitor**. Long-lived
sensitive data raises the quantum-safe and TLS 1.3 items to Fix now.

Client status (Not started / In progress / Done) survives regeneration. An item a later scan
no longer triggers is marked **done, confirmed**, unless the same problem merely moved to a
different owner. That's a regroup, not a fix: it's never reported as confirmed, and the new
item inherits the status.
