import "server-only";
import { createHash } from "node:crypto";
import { scannerEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

const BUCKET = "reports";

/** HTML -> PDF via the scanner service's sandboxed renderer (no network, no file access). */
export async function renderPdf(html: string): Promise<Buffer> {
  const env = scannerEnv();
  const res = await fetch(`${env.SCANNER_URL}/render-pdf`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.SCANNER_API_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ html }),
    signal: AbortSignal.timeout(90_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`PDF renderer returned ${res.status}`);
  const blocked = Number(res.headers.get("x-blocked-resources") ?? "0");
  if (blocked > 0) console.warn(`report render refused ${blocked} external resource(s)`);
  return Buffer.from(await res.arrayBuffer());
}

export const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

export async function storePdf(path: string, pdf: Buffer): Promise<void> {
  const { error } = await createAdminClient().storage.from(BUCKET)
    .upload(path, pdf, { contentType: "application/pdf", upsert: false });
  if (error) throw new Error(`Couldn't store the PDF: ${error.message}`);
}

/** Caller MUST have already checked (via RLS) that the user may see this report. */
export async function loadPdf(path: string): Promise<Buffer | null> {
  const { data, error } = await createAdminClient().storage.from(BUCKET).download(path);
  if (error || !data) return null;
  return Buffer.from(await data.arrayBuffer());
}
