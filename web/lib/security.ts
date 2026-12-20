import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { appEnv } from "@/lib/env";

/** Keyed hash with a purpose label, so a value hashed for one use can't be replayed in another. */
export function hmac(purpose: string, value: string): string {
  return createHmac("sha256", appEnv().APP_SECRET).update(`${purpose}:${value}`).digest("hex");
}

export function hmacEquals(purpose: string, value: string, mac: string | undefined): boolean {
  if (!mac) return false;
  const expected = Buffer.from(hmac(purpose, value), "hex");
  const given = Buffer.from(mac, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Client IP from the platform proxy. Vercel overwrites x-forwarded-for, so its
 * first entry is trustworthy there. Self-hosting must put a proxy in front that
 * does the same, or visitors could spoof this and dodge per-IP limits.
 */
export function clientIp(headers: Headers): string {
  const fwd = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || headers.get("x-real-ip") || "unknown";
}
