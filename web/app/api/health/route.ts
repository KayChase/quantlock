import { NextResponse, connection } from "next/server";
import { getScannerHealth } from "@/lib/scanner";

// Liveness for the web app plus reachability of the scanner. Deliberately
// exposes only coarse status, not versions, to unauthenticated callers.
export async function GET() {
  await connection();
  const scanner = await getScannerHealth();
  return NextResponse.json({
    web: "ok",
    scanner: scanner.ok ? "ok" : "unreachable",
  });
}
