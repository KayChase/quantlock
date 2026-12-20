import type { MetadataRoute } from "next";

// Client areas and private result links stay out of search engines. (Each of
// those pages also sets noindex; this keeps crawlers from even fetching them.)
export default function robots(): MetadataRoute.Robots {
  const base = process.env.NEXT_PUBLIC_SITE_URL;
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/portal", "/check/", "/reports/", "/auth/", "/api/", "/login"] },
    ...(base ? { sitemap: new URL("/sitemap.xml", base).toString() } : {}),
  };
}
