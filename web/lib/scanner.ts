import "server-only";
import { scannerEnv } from "@/lib/env";
import type { HealthResponse, ScanResult } from "@/lib/types/scan";

// All scanner calls go through the server with the shared bearer token; the
// browser never talks to the scanner directly.
export async function getScannerHealth(): Promise<
  { ok: true; data: HealthResponse } | { ok: false; error: string }
> {
  try {
    const env = scannerEnv();
    const res = await fetch(`${env.SCANNER_URL}/health`, {
      headers: { Authorization: `Bearer ${env.SCANNER_API_TOKEN}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { ok: false, error: `Scanner responded ${res.status}` };
    return { ok: true, data: (await res.json()) as HealthResponse };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}

export type ScanCallResult =
  | { ok: true; result: ScanResult }
  | { ok: false; kind: "invalid" | "busy" | "unavailable"; message: string };

export async function scanHost(
  hostname: string,
  profile: "quick" | "full",
  requestedBy: string,
): Promise<ScanCallResult> {
  const env = scannerEnv();
  let res: Response;
  try {
    res = await fetch(`${env.SCANNER_URL}/scan`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.SCANNER_API_TOKEN}`,
        "Content-Type": "application/json",
        "X-Requested-By": requestedBy,
      },
      body: JSON.stringify({ hostname, port: 443, profile }),
      cache: "no-store",
      signal: AbortSignal.timeout(45_000),
    });
  } catch (err) {
    console.error("scanner request failed", err);
    return { ok: false, kind: "unavailable", message: "Our scanner is temporarily unavailable." };
  }
  if (res.status === 422) {
    const body = (await res.json().catch(() => null)) as { detail?: unknown } | null;
    const detail = typeof body?.detail === "string" ? body.detail : "That domain can't be checked.";
    return { ok: false, kind: "invalid", message: detail };
  }
  if (res.status === 429 || res.status === 503) {
    return { ok: false, kind: "busy", message: "That site is being checked right now. Try again in a minute." };
  }
  if (!res.ok) {
    return { ok: false, kind: "unavailable", message: "Our scanner is temporarily unavailable." };
  }
  return { ok: true, result: (await res.json()) as ScanResult };
}
