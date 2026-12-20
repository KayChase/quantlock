import type { MetadataRoute } from "next";

const pages = ["/", "/request-audit", "/how-we-score", "/about", "/terms", "/privacy"];

export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  return pages.map((p) => ({ url: new URL(p, base).toString(), changeFrequency: "monthly", priority: p === "/" ? 1 : 0.6 }));
}
