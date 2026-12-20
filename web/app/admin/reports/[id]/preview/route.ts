import { type NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { renderReportHtml } from "@/lib/report/render";
import type { ReportSnapshot } from "@/lib/report/types";
import { createClient } from "@/lib/supabase/server";

// Live HTML preview for the editor iframe. Locked down: admins only, and a CSP that
// blocks scripts and any network fetch, so even unexpected content can't do anything.
export async function GET(_req: NextRequest, ctx: RouteContext<"/admin/reports/[id]/preview">) {
  const user = await getSessionUser();
  if (!user?.isAdmin) return new NextResponse("Not found", { status: 404 });
  const { id } = await ctx.params;
  const { data: r } = await (await createClient()).from("reports")
    .select("title, exec_summary, notes, snapshot, status, published_at").eq("id", id).maybeSingle();
  if (!r) return new NextResponse("Not found", { status: 404 });
  const html = renderReportHtml(r.snapshot as unknown as ReportSnapshot, {
    title: r.title, execSummary: r.exec_summary ?? "", notes: r.notes ?? "", status: r.status, publishedAt: r.published_at,
  });
  return new NextResponse(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-ancestors 'self'; sandbox",
      "Cache-Control": "private, no-store",
      "X-Frame-Options": "SAMEORIGIN",
    },
  });
}
