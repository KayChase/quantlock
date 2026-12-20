import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";
const analyticsOrigin = process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN
  ? new URL(process.env.NEXT_PUBLIC_PLAUSIBLE_SCRIPT || "https://plausible.io/js/script.js").origin
  : "";

// Static CSP (no nonces): nonces would force every page to render per request and
// give up the prerendered shells. 'unsafe-inline' scripts are still needed for
// Next's inline bootstrap, so the real protection against injected HTML is React's
// escaping plus no dangerouslySetInnerHTML anywhere. This policy still blocks
// third-party scripts, plugins, <base> hijacking, form posts to other sites and
// framing.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}${analyticsOrigin ? ` ${analyticsOrigin}` : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${analyticsOrigin ? ` ${analyticsOrigin}` : ""}${isDev ? " ws:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  // Only when the site itself is HTTPS, or a local production build on http:// breaks.
  ...(process.env.NEXT_PUBLIC_SITE_URL?.startsWith("https://") ? ["upgrade-insecure-requests"] : []),
].join("; ");

const nextConfig: NextConfig = {
  // standalone output gives a small self-contained server for the Docker image;
  // Vercel ignores it, so the same config works for both targets.
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
        ],
      },
      {
        // Nothing may be framed, except the report preview, which our own editor
        // frames (that route sends its own SAMEORIGIN + CSP frame-ancestors 'self').
        // (Two CSP headers would both apply, so the preview is excluded here too.)
        source: "/((?!admin/reports/[^/]+/preview$).*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: csp },
        ],
      },
    ];
  },
};

export default nextConfig;
