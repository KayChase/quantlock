import type { NextRequest } from "next/server";

/**
 * Absolute URL on this site for redirects. Never derive it from request.url: in
 * a container that reflects the bind address (0.0.0.0), not what the visitor
 * typed, so cookies don't match. Prefer NEXT_PUBLIC_SITE_URL; otherwise use the
 * Host the browser sent (via the platform proxy).
 */
export function siteUrl(path: string, request: NextRequest): URL {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  if (configured) return new URL(path, configured);
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const proto =
    request.headers.get("x-forwarded-proto") ?? (request.nextUrl.protocol.replace(":", "") || "http");
  return new URL(path, host ? `${proto}://${host}` : request.url);
}

/**
 * The public base URL for links that leave the request (for example in
 * emails). There's no request Host to fall back on there, so production refuses to
 * guess: a relative or wrong link in a client email is worse than a loud error.
 */
export function publicSiteUrl(path = ""): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "");
  if (configured) return `${configured}${path}`;
  if (process.env.NODE_ENV === "production") throw new Error("NEXT_PUBLIC_SITE_URL must be set in production");
  return `http://localhost:3000${path}`;
}
