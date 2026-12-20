import { type NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { loadPdf } from "@/lib/report/pdf";
import { createClient } from "@/lib/supabase/server";
import { ok } from "@/lib/supabase/ok";

// Download a published report. Who may see it is decided by RLS on `reports`
// (clients: their own org's published reports; admins: all). Only then do we
// fetch the file from the private bucket with the service role.
export async function GET(_req: NextRequest, ctx: RouteContext<"/reports/[id]/pdf">) {
  const user = await getSessionUser();
  if (!user) return new NextResponse("Not found", { status: 404 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });
  const r = ok(await (await createClient()).from("reports")
    .select("org_id, pdf_path, published_at, organizations(name)").eq("id", id).eq("status", "published").maybeSingle());
  if (!r?.pdf_path) return new NextResponse("Not found", { status: 404 });
  const pdf = await loadPdf(r.pdf_path);
  if (!pdf) return new NextResponse("Not found", { status: 404 });
  await audit(user.id, "report.download", { orgId: r.org_id, type: "report", id });
  const name = `${(r.organizations?.name ?? "report").replace(/[^\w.-]+/g, "-")}-readiness-report-${r.published_at?.slice(0, 10)}.pdf`;
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
