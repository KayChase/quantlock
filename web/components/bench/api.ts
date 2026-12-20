"use client";

/** Calls the bench service through the admin-only proxy. Throws with a readable message. */
export async function benchApi<T>(path: string, init?: { method?: "GET" | "POST"; body?: unknown }): Promise<T> {
  const res = await fetch(`/api/admin/bench/${path}`, {
    method: init?.method ?? "GET",
    headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error(errorMessage(data, res.status));
  return data as T;
}

function errorMessage(data: unknown, status: number): string {
  const detail = (data as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    // FastAPI validation errors: [{loc: [...], msg: "..."}]
    return detail
      .map((d: { loc?: unknown[]; msg?: string }) => {
        const field = (d.loc ?? []).filter((x) => typeof x === "string" && !["body", "load", "breaking_point"].includes(x)).join(".");
        return `${field ? `${field}: ` : ""}${(d.msg ?? "invalid").replace(/^Value error, /, "")}`;
      })
      .join(" · ");
  }
  return `The bench service returned an error (${status}).`;
}

export const reportUrl = (test?: string | null, pqc?: string | null) => {
  const q = new URLSearchParams();
  if (test) q.set("test", test);
  if (pqc) q.set("pqc", pqc);
  return `/api/admin/bench/report.html?${q}`;
};
