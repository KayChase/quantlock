import { type NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { allowedRoute, auditAction, safeQuery } from "@/lib/bench/routes";
import { benchConfig } from "@/lib/bench/server";
import type { Json } from "@/lib/types/database";

// Admin-only proxy to the bench service, which lives on an internal network the
// browser can't reach. Only allowlisted routes pass; state changes are audit-logged.
const MAX_BODY = 20_000;

async function handle(req: NextRequest, ctx: RouteContext<"/api/admin/bench/[...path]">, method: "GET" | "POST") {
  const user = await getSessionUser();
  if (!user?.isAdmin) return NextResponse.json({ detail: "Not found" }, { status: 404 });
  const cfg = benchConfig();
  if (!cfg) return NextResponse.json({ detail: "The benchmark lab isn't enabled here." }, { status: 503 });
  const path = (await ctx.params).path.join("/");
  if (!allowedRoute(method, path)) return NextResponse.json({ detail: "Not found" }, { status: 404 });

  let body: string | undefined;
  if (method === "POST") {
    body = await req.text();
    if (body.length > MAX_BODY) return NextResponse.json({ detail: "Request too large" }, { status: 413 });
  }
  let upstream: Response;
  try {
    upstream = await fetch(`${cfg.url}/${path}${safeQuery(req.nextUrl.searchParams)}`, {
      method,
      headers: { Authorization: `Bearer ${cfg.token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body || undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return NextResponse.json({ detail: "The bench service isn't responding. Is the bench container running?" }, { status: 502 });
  }

  const action = auditAction(method, path);
  if (action && upstream.ok) {
    let meta: Record<string, Json> = {};
    try {
      meta = body ? { config: JSON.parse(body) as Json } : {};
    } catch {
      /* body already validated upstream; log without it */
    }
    await audit(user.id, action, { type: "bench", id: path.split("/")[1] }, meta);
  }

  const headers = new Headers({ "Cache-Control": "no-store" });
  for (const h of ["content-type", "content-disposition"]) {
    const v = upstream.headers.get(h);
    if (v) headers.set(h, v);
  }
  return new NextResponse(upstream.body, { status: upstream.status, headers });
}

export async function GET(req: NextRequest, ctx: RouteContext<"/api/admin/bench/[...path]">) {
  return handle(req, ctx, "GET");
}

export async function POST(req: NextRequest, ctx: RouteContext<"/api/admin/bench/[...path]">) {
  return handle(req, ctx, "POST");
}
