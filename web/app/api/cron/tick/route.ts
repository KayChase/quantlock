import { timingSafeEqual } from "node:crypto";
import { type NextRequest, NextResponse, connection } from "next/server";
import { purgeExpired, sendDigests, sendPendingAlerts, snapshotMonitoredScores } from "@/lib/monitoring/cron";

// Called every few minutes: by Vercel Cron in production (vercel.json), by the
// `cron` service in docker-compose locally. Protected by CRON_SECRET.
export const maxDuration = 300;

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function tick(req: NextRequest) {
  await connection();
  if (!authorized(req)) return new NextResponse("Not found", { status: 404 });
  const started = Date.now();
  const result: Record<string, unknown> = {};
  // Each step is independent and idempotent; one failing doesn't stop the others.
  for (const [name, step] of [
    ["scores", snapshotMonitoredScores],
    ["alerts", sendPendingAlerts],
    ["digests", () => sendDigests()],
    ["purged_free_checks", purgeExpired],
  ] as const) {
    try {
      result[name] = await step();
    } catch (err) {
      console.error(`cron step ${name} failed`, err);
      result[name] = "error";
    }
  }
  return NextResponse.json({ ok: true, ms: Date.now() - started, ...result });
}

export const GET = tick; // Vercel Cron sends GET with "Authorization: Bearer $CRON_SECRET"
export const POST = tick;
